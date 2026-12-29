"""
gnomad_service.py
-----------------
Real gnomAD v4 (GRCh38) GraphQL client with rate limiting, retries, 2s timeout,
and SQLite caching (`gnomad_cache`) for offline resilience.
Never fabricates allele frequencies or rsIDs; absent or unreachable entries
return `not found / unavailable`.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from collections import deque
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

import requests

from backend.app.models import database as db_mod


GNOMAD_GRAPHQL_URL = "https://gnomad.broadinstitute.org/api"
GNOMAD_DATASET = "gnomad_r4"
REQUEST_TIMEOUT_SECONDS = 2.0
MAX_RETRIES = 2
BATCH_SIZE = 3


class _RateLimiter:
    """Thread-safe minimum-interval + sliding-window rate limiter."""

    def __init__(self, max_calls: int = 10, window_seconds: float = 60.0, min_interval: float = 0.25):
        self.max_calls = max_calls
        self.window_seconds = window_seconds
        self.min_interval = min_interval
        self._lock = threading.Lock()
        self._calls: deque[float] = deque()
        self._last_call: float = 0.0

    def acquire(self) -> None:
        with self._lock:
            now = time.monotonic()
            # Prune expired timestamps
            while self._calls and (now - self._calls[0]) >= self.window_seconds:
                self._calls.popleft()

            sleep_for = 0.0
            if len(self._calls) >= self.max_calls:
                sleep_for = max(sleep_for, self.window_seconds - (now - self._calls[0]) + 0.01)
            if self._last_call > 0.0:
                since_last = now - self._last_call
                if since_last < self.min_interval:
                    sleep_for = max(sleep_for, self.min_interval - since_last)

            if sleep_for > 0.0:
                time.sleep(sleep_for)
                now = time.monotonic()
                while self._calls and (now - self._calls[0]) >= self.window_seconds:
                    self._calls.popleft()

            self._calls.append(now)
            self._last_call = now


def normalize_chrom(chrom: str) -> str:
    c = str(chrom).strip()
    if c.lower().startswith("chr"):
        c = c[3:]
    return c


def build_variant_id(chrom: str, pos: int, ref: str, alt: str) -> str:
    return f"{normalize_chrom(chrom)}-{int(pos)}-{ref.strip().upper()}-{alt.strip().upper()}"


def _extract_subset_af(variant_obj: Dict[str, Any]) -> Dict[str, Any]:
    """Extracts global and SAS allele counts/frequencies from gnomAD v4 joint/genome/exome."""
    rsids = variant_obj.get("rsids") or []
    rsid = rsids[0] if isinstance(rsids, list) and rsids else None

    af_global: Optional[float] = None
    ac_global: Optional[int] = None
    an_global: Optional[int] = None
    af_sas: Optional[float] = None
    ac_sas: Optional[int] = None
    an_sas: Optional[int] = None
    source_subset: Optional[str] = None

    for subset_name in ("joint", "genome", "exome"):
        subset = variant_obj.get(subset_name)
        if not isinstance(subset, dict):
            continue
        an = subset.get("an")
        ac = subset.get("ac")
        if an_global is None and isinstance(an, (int, float)) and an > 0 and ac is not None:
            ac_global = int(ac)
            an_global = int(an)
            af_global = float(ac) / float(an)
            source_subset = subset_name

        if af_sas is None:
            pops = subset.get("populations") or []
            for pop in pops:
                if isinstance(pop, dict) and pop.get("id") == "sas":
                    pop_an = pop.get("an")
                    pop_ac = pop.get("ac")
                    if isinstance(pop_an, (int, float)) and pop_an > 0 and pop_ac is not None:
                        ac_sas = int(pop_ac)
                        an_sas = int(pop_an)
                        af_sas = float(pop_ac) / float(pop_an)
                        if source_subset is None:
                            source_subset = subset_name
                    break

    return {
        "rsid": rsid,
        "af_sas": af_sas,
        "af_global": af_global,
        "ac_sas": ac_sas,
        "an_sas": an_sas,
        "ac_global": ac_global,
        "an_global": an_global,
        "source_subset": source_subset,
    }


class GnomadFilterService:
    """
    Real gnomAD v4 (GRCh38) client with SQLite cache persistence.
    """

    _rate_limiter = _RateLimiter(max_calls=25, window_seconds=60.0, min_interval=0.2)

    @classmethod
    def get_cache_stats(cls) -> Dict[str, Any]:
        conn = db_mod.get_db_connection()
        try:
            row = conn.execute(
                """
                SELECT
                    COUNT(*) AS total_cached,
                    SUM(CASE WHEN found = 1 THEN 1 ELSE 0 END) AS found_count,
                    SUM(CASE WHEN found = 0 THEN 1 ELSE 0 END) AS not_found_count,
                    MAX(fetched_at) AS last_fetched_at
                FROM gnomad_cache
                """
            ).fetchone()
            return {
                "total_cached": int(row["total_cached"] or 0) if row else 0,
                "found_count": int(row["found_count"] or 0) if row else 0,
                "not_found_count": int(row["not_found_count"] or 0) if row else 0,
                "last_fetched_at": row["last_fetched_at"] if row else None,
            }
        except sqlite3.OperationalError:
            return {
                "total_cached": 0,
                "found_count": 0,
                "not_found_count": 0,
                "last_fetched_at": None,
            }
        finally:
            conn.close()

    @classmethod
    def get_status(cls) -> Dict[str, Any]:
        stats = cls.get_cache_stats()
        has_cache = stats["total_cached"] > 0
        return {
            "feature": "gnomAD v4 Germline Population Filter (GRCh38 / South Asian + Global)",
            "dataset": GNOMAD_DATASET,
            "endpoint": GNOMAD_GRAPHQL_URL,
            "status": "integrated" if has_cache else "online_ready",
            "message": (
                f"Real gnomAD v4 GraphQL lookup active with {stats['total_cached']} cached variants in SQLite."
                if has_cache
                else "Real gnomAD v4 GraphQL client configured (timeout 2s, retries 2, SQLite cache)."
            ),
            "cache": stats,
        }

    @classmethod
    def _read_cache(cls, variant_ids: Sequence[str]) -> Dict[str, Dict[str, Any]]:
        if not variant_ids:
            return {}
        conn = db_mod.get_db_connection()
        try:
            placeholders = ",".join("?" for _ in variant_ids)
            rows = conn.execute(
                f"""
                SELECT variant_id, chrom, pos, ref, alt, dataset, found, status,
                       rsid, af_sas, af_global, ac_sas, an_sas, ac_global, an_global,
                       source_subset, fetched_at
                FROM gnomad_cache
                WHERE variant_id IN ({placeholders})
                """,
                list(variant_ids),
            ).fetchall()
            return {r["variant_id"]: dict(r) for r in rows}
        except sqlite3.OperationalError:
            return {}
        finally:
            conn.close()

    @classmethod
    def _write_cache_rows(cls, entries: Sequence[Dict[str, Any]]) -> None:
        if not entries:
            return
        conn = db_mod.get_db_connection()
        try:
            with conn:
                for e in entries:
                    # Never persist transient network errors ("unavailable") to cache
                    if e.get("status") not in ("found", "not_found"):
                        continue
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO gnomad_cache (
                            variant_id, chrom, pos, ref, alt, dataset, found, status,
                            rsid, af_sas, af_global, ac_sas, an_sas, ac_global, an_global,
                            source_subset, raw_json, fetched_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            e["variant_id"],
                            e["chrom"],
                            int(e["pos"]),
                            e["ref"],
                            e["alt"],
                            GNOMAD_DATASET,
                            1 if e["status"] == "found" else 0,
                            e["status"],
                            e.get("rsid"),
                            e.get("af_sas"),
                            e.get("af_global"),
                            e.get("ac_sas"),
                            e.get("an_sas"),
                            e.get("ac_global"),
                            e.get("an_global"),
                            e.get("source_subset"),
                            e.get("raw_json"),
                            e["fetched_at"],
                        ),
                    )
        finally:
            conn.close()

    @classmethod
    def _query_gnomad_batch(
        cls,
        variants: Sequence[Tuple[str, int, str, str]],
        timeout: float = REQUEST_TIMEOUT_SECONDS,
        max_retries: int = MAX_RETRIES,
    ) -> Tuple[Dict[str, Dict[str, Any]], Optional[str]]:
        """
        Queries gnomAD GraphQL for up to `BATCH_SIZE` variants in one aliased query.
        Returns (results_by_variant_id, error_message_or_none).
        """
        if not variants:
            return {}, None

        alias_map: Dict[str, Tuple[str, str, int, str, str]] = {}
        selections: List[str] = []
        for idx, (chrom, pos, ref, alt) in enumerate(variants):
            vid = build_variant_id(chrom, pos, ref, alt)
            alias = f"v{idx}"
            alias_map[alias] = (vid, str(chrom), int(pos), ref.strip().upper(), alt.strip().upper())
            selections.append(
                f'{alias}: variant(variantId: "{vid}", dataset: {GNOMAD_DATASET}) {{ '
                "variant_id rsids "
                "joint { ac an populations { id ac an } } "
                "genome { ac an populations { id ac an } } "
                "exome { ac an populations { id ac an } } "
                "}"
            )

        query = "query { " + " ".join(selections) + " }"
        last_err: Optional[str] = None
        payload: Optional[Dict[str, Any]] = None

        for attempt in range(max_retries + 1):
            try:
                cls._rate_limiter.acquire()
                resp = requests.post(
                    GNOMAD_GRAPHQL_URL,
                    json={"query": query},
                    headers={"Content-Type": "application/json", "Accept": "application/json"},
                    timeout=timeout,
                )
                if resp.status_code == 200:
                    body = resp.json()
                    if isinstance(body, dict) and "data" in body and isinstance(body["data"], dict):
                        payload = body["data"]
                        last_err = None
                        break
                    last_err = "Unexpected gnomAD response shape"
                elif resp.status_code in (429, 500, 502, 503, 504):
                    last_err = f"gnomAD HTTP {resp.status_code}"
                else:
                    last_err = f"gnomAD HTTP {resp.status_code}"
                    break
            except (requests.RequestException, TimeoutError, ValueError) as exc:
                last_err = str(exc)

            if attempt < max_retries:
                time.sleep(0.25 * (attempt + 1))

        now_iso = datetime.now(timezone.utc).isoformat()
        results: Dict[str, Dict[str, Any]] = {}

        if payload is None:
            for alias, (vid, chrom, pos, ref, alt) in alias_map.items():
                results[vid] = {
                    "variant_id": vid,
                    "chrom": chrom,
                    "pos": pos,
                    "ref": ref,
                    "alt": alt,
                    "dataset": GNOMAD_DATASET,
                    "found": 0,
                    "status": "unavailable",
                    "rsid": None,
                    "af_sas": None,
                    "af_global": None,
                    "ac_sas": None,
                    "an_sas": None,
                    "ac_global": None,
                    "an_global": None,
                    "source_subset": None,
                    "fetched_at": now_iso,
                    "error": last_err or "unavailable",
                }
            return results, (last_err or "gnomAD API unavailable")

        to_cache: List[Dict[str, Any]] = []
        for alias, (vid, chrom, pos, ref, alt) in alias_map.items():
            v_data = payload.get(alias)
            if v_data is None:
                entry = {
                    "variant_id": vid,
                    "chrom": chrom,
                    "pos": pos,
                    "ref": ref,
                    "alt": alt,
                    "dataset": GNOMAD_DATASET,
                    "found": 0,
                    "status": "not_found",
                    "rsid": None,
                    "af_sas": None,
                    "af_global": None,
                    "ac_sas": None,
                    "an_sas": None,
                    "ac_global": None,
                    "an_global": None,
                    "source_subset": None,
                    "raw_json": None,
                    "fetched_at": now_iso,
                }
            else:
                extracted = _extract_subset_af(v_data)
                entry = {
                    "variant_id": vid,
                    "chrom": chrom,
                    "pos": pos,
                    "ref": ref,
                    "alt": alt,
                    "dataset": GNOMAD_DATASET,
                    "found": 1,
                    "status": "found",
                    "rsid": extracted["rsid"],
                    "af_sas": extracted["af_sas"],
                    "af_global": extracted["af_global"],
                    "ac_sas": extracted["ac_sas"],
                    "an_sas": extracted["an_sas"],
                    "ac_global": extracted["ac_global"],
                    "an_global": extracted["an_global"],
                    "source_subset": extracted["source_subset"],
                    "raw_json": json.dumps(v_data),
                    "fetched_at": now_iso,
                }
            to_cache.append(entry)
            public_entry = {k: v for k, v in entry.items() if k != "raw_json"}
            results[vid] = public_entry

        cls._write_cache_rows(to_cache)
        return results, None

    @classmethod
    def lookup_variants(
        cls,
        variants: Sequence[Tuple[str, int, str, str]],
        allow_network: bool = True,
        refresh: bool = False,
        max_live_batches: Optional[int] = None,
    ) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, Any]]:
        """
        Resolves gnomAD v4 frequencies for a sequence of (chrom, pos, ref, alt).
        Uses SQLite cache first unless `refresh=True`, then queries gnomAD API in batches.
        Returns (results_by_variant_id, lookup_meta).
        """
        normalized: List[Tuple[str, str, int, str, str]] = []
        seen_ids = set()
        for chrom, pos, ref, alt in variants:
            vid = build_variant_id(chrom, pos, ref, alt)
            if vid not in seen_ids:
                seen_ids.add(vid)
                normalized.append((vid, str(chrom), int(pos), ref.strip().upper(), alt.strip().upper()))

        cached = {} if refresh else cls._read_cache([v[0] for v in normalized])
        results: Dict[str, Dict[str, Any]] = {}
        missing: List[Tuple[str, int, str, str]] = []
        cache_hits = 0

        for vid, chrom, pos, ref, alt in normalized:
            if vid in cached:
                row = cached[vid]
                row["from_cache"] = True
                results[vid] = row
                cache_hits += 1
            else:
                missing.append((chrom, pos, ref, alt))

        live_queries = 0
        network_error: Optional[str] = None
        network_attempted = False

        if missing and allow_network:
            network_attempted = True
            batches = [missing[i : i + BATCH_SIZE] for i in range(0, len(missing), BATCH_SIZE)]
            if max_live_batches is not None:
                batches = batches[:max_live_batches]

            for batch in batches:
                batch_res, err = cls._query_gnomad_batch(batch)
                for vid, entry in batch_res.items():
                    entry["from_cache"] = False
                    results[vid] = entry
                if err:
                    network_error = err
                    # Stop hammering an unreachable API in this request
                    break
                live_queries += len(batch)

        # Fill any remaining un-queried entries as unavailable (do not fabricate)
        now_iso = datetime.now(timezone.utc).isoformat()
        for vid, chrom, pos, ref, alt in normalized:
            if vid not in results:
                results[vid] = {
                    "variant_id": vid,
                    "chrom": chrom,
                    "pos": pos,
                    "ref": ref,
                    "alt": alt,
                    "dataset": GNOMAD_DATASET,
                    "found": 0,
                    "status": "unavailable",
                    "rsid": None,
                    "af_sas": None,
                    "af_global": None,
                    "ac_sas": None,
                    "an_sas": None,
                    "ac_global": None,
                    "an_global": None,
                    "source_subset": None,
                    "fetched_at": now_iso,
                    "from_cache": False,
                }

        meta = {
            "total_requested": len(normalized),
            "cache_hits": cache_hits,
            "live_queried": live_queries,
            "network_attempted": network_attempted,
            "network_error": network_error,
            "offline_cached_mode": bool((not allow_network or network_error) and cache_hits > 0),
        }
        return results, meta

    @classmethod
    def lookup_variant(
        cls,
        chrom: str,
        pos: int,
        ref: str,
        alt: str,
        threshold: float = 0.001,
        allow_network: bool = True,
        refresh: bool = False,
    ) -> Dict[str, Any]:
        """Single variant lookup + classification against `threshold`."""
        vid = build_variant_id(chrom, pos, ref, alt)
        results, meta = cls.lookup_variants(
            [(chrom, pos, ref, alt)],
            allow_network=allow_network,
            refresh=refresh,
        )
        entry = results[vid]
        classified = cls._classify_candidate(
            variant_row={"chrom": chrom, "pos": int(pos), "ref": ref, "alt": alt},
            gnomad_entry=entry,
            threshold=threshold,
        )
        classified["meta"] = meta
        return classified

    @staticmethod
    def _classify_candidate(
        variant_row: Dict[str, Any],
        gnomad_entry: Dict[str, Any],
        threshold: float,
    ) -> Dict[str, Any]:
        status_raw = gnomad_entry.get("status", "unavailable")
        af_sas = gnomad_entry.get("af_sas")
        af_global = gnomad_entry.get("af_global")

        if status_raw == "found":
            afs = [v for v in (af_sas, af_global) if isinstance(v, (int, float))]
            if afs:
                max_af = max(afs)
                filter_status = "Flagged germline" if max_af >= threshold else "Kept"
            else:
                filter_status = "not found / unavailable"
        else:
            filter_status = "not found / unavailable"

        is_call = variant_row.get("is_variant_call")
        model_call = (
            "Somatic Call"
            if is_call == 1
            else ("Filtered / Ref" if is_call == 0 else variant_row.get("classification"))
        )

        return {
            "id": variant_row.get("id"),
            "variant_key": variant_row.get("variant_key")
            or f"{variant_row.get('chrom')}:{variant_row.get('pos')}{variant_row.get('ref')}>{variant_row.get('alt')}",
            "variant_id": gnomad_entry.get("variant_id"),
            "chrom": variant_row.get("chrom"),
            "pos": int(variant_row.get("pos")),
            "ref": variant_row.get("ref"),
            "alt": variant_row.get("alt"),
            "vaf": variant_row.get("vaf"),
            "depth": variant_row.get("depth"),
            "alt_count": variant_row.get("alt_count"),
            "is_low_vaf": bool(variant_row.get("is_low_vaf", 0)),
            "probability": variant_row.get("probability"),
            "is_variant_call": is_call,
            "model_call": model_call,
            "truth_label": variant_row.get("truth_label"),
            "gnomad_status": status_raw,
            "filter_status": filter_status,
            "rsid": gnomad_entry.get("rsid"),
            "af_sas": af_sas,
            "af_global": af_global,
            "ac_sas": gnomad_entry.get("ac_sas"),
            "an_sas": gnomad_entry.get("an_sas"),
            "ac_global": gnomad_entry.get("ac_global"),
            "an_global": gnomad_entry.get("an_global"),
            "source_subset": gnomad_entry.get("source_subset"),
            "from_cache": bool(gnomad_entry.get("from_cache", False)),
            "fetched_at": gnomad_entry.get("fetched_at"),
        }

    @classmethod
    def filter_job_candidates(
        cls,
        job_id: str,
        threshold: float = 0.001,
        allow_network: bool = True,
        refresh: bool = False,
        max_live_batches: Optional[int] = 4,
    ) -> Dict[str, Any]:
        """
        Annotates all candidate variants of `job_id` using SQLite gnomAD cache
        and live gnomAD v4 GraphQL queries (`gnomad_r4`).
        """
        conn = db_mod.get_db_connection()
        try:
            job_row = conn.execute(
                "SELECT id, config_json, summary_json FROM analysis_jobs WHERE id = ?",
                (job_id,),
            ).fetchone()
            if not job_row:
                return {"error": "Job not found", "job_id": job_id}

            rows = conn.execute(
                """
                SELECT id, variant_key, chrom, pos_1based AS pos, ref, alt,
                       vaf, depth, alt_count, is_low_vaf, probability,
                       is_variant_call, truth_label
                FROM variant_results
                WHERE job_id = ?
                ORDER BY probability DESC, id ASC
                """,
                (job_id,),
            ).fetchall()
            candidates = [dict(r) for r in rows]
        finally:
            conn.close()

        config_meta = {}
        summary_meta = {}
        try:
            config_meta = json.loads(job_row["config_json"] or "{}")
            summary_meta = json.loads(job_row["summary_json"] or "{}")
        except Exception:
            pass
        sample_name = summary_meta.get("dataset_name") or config_meta.get("dataset_name") or job_id
        checkpoint_name = summary_meta.get("checkpoint_name") or config_meta.get("checkpoint_name") or "best.pt"

        lookup_input = [(c["chrom"], int(c["pos"]), c["ref"], c["alt"]) for c in candidates]
        gnomad_map, meta = cls.lookup_variants(
            lookup_input,
            allow_network=allow_network,
            refresh=refresh,
            max_live_batches=max_live_batches,
        )

        classified: List[Dict[str, Any]] = []
        kept_count = 0
        flagged_count = 0
        not_found_count = 0
        unavailable_count = 0

        for cand in candidates:
            vid = build_variant_id(cand["chrom"], int(cand["pos"]), cand["ref"], cand["alt"])
            entry = gnomad_map.get(vid, {"variant_id": vid, "status": "unavailable"})
            item = cls._classify_candidate(cand, entry, threshold)
            classified.append(item)

            if item["filter_status"] == "Flagged germline":
                flagged_count += 1
            elif item["filter_status"] == "Kept":
                kept_count += 1
            elif item["gnomad_status"] == "not_found":
                not_found_count += 1
            else:
                unavailable_count += 1

        total = len(classified)
        # Mode logic so the frontend knows whether real data is live, cached offline, or unavailable
        has_any_resolved = (kept_count + flagged_count + not_found_count) > 0
        if not has_any_resolved:
            mode = "unavailable"
        elif meta["offline_cached_mode"] or (meta["network_error"] and has_any_resolved):
            mode = "offline_cached"
        elif not allow_network and has_any_resolved:
            mode = "offline_cached"
        else:
            mode = "live"

        return {
            "job_id": job_id,
            "sample_name": sample_name,
            "checkpoint_name": checkpoint_name,
            "dataset": GNOMAD_DATASET,
            "reference_genome": "GRCh38",
            "threshold": float(threshold),
            "mode": mode,
            "network_error": meta["network_error"],
            "offline_notice": (
                "offline - showing cached results"
                if mode == "offline_cached"
                else None
            ),
            "summary": {
                "candidates_before": total,
                "candidates_after": total - flagged_count,
                "kept_low_af": kept_count,
                "flagged_germline": flagged_count,
                "not_found": not_found_count,
                "unavailable": unavailable_count,
                "resolved_count": kept_count + flagged_count + not_found_count,
                "found_in_gnomad": kept_count + flagged_count,
            },
            "cache": cls.get_cache_stats(),
            "meta": meta,
            "candidates": classified,
            "research_use_only": True,
        }
