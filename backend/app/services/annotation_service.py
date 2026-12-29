import logging
import os
import time
import requests
from backend.app.config import Config

logger = logging.getLogger(__name__)

CLINVAR_ESEARCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
CLINVAR_ESUMMARY = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi"


class AnnotationService:
    _health_cache = {"ts": 0.0, "result": None}
    _HEALTH_TTL_SEC = 60.0

    @classmethod
    def check_clinvar_health(cls, force: bool = False) -> dict:
        now = time.monotonic()
        if not force and cls._health_cache["result"] is not None and (now - cls._health_cache["ts"]) < cls._HEALTH_TTL_SEC:
            return cls._health_cache["result"]

        if os.environ.get("EXPLAINSOMATIC_OFFLINE", "0") == "1":
            res = {
                "online": False,
                "status": "offline",
                "status_text": "ClinVar: offline (cached results only)",
            }
            cls._health_cache = {"ts": now, "result": res}
            return res

        try:
            r = requests.get(
                CLINVAR_ESEARCH,
                params={"db": "clinvar", "term": "TP53[gene]", "retmax": "0", "retmode": "json"},
                timeout=1.5,
            )
            r.raise_for_status()
            res = {
                "online": True,
                "status": "online",
                "status_text": "ClinVar: online (NCBI E-utilities)",
            }
        except Exception:
            res = {
                "online": False,
                "status": "offline",
                "status_text": "ClinVar: offline (cached results only)",
            }

        cls._health_cache = {"ts": now, "result": res}
        return res

    @classmethod
    def annotate_variant(cls, chrom: str, pos_1based: int, ref: str, alt: str,
                         genome_build: str = "GRCh38", offline: bool = False) -> dict:
        """
        Retrieves ClinVar annotations (when online) without placeholder rows.
        Never invents cached clinical calls.
        """
        sources = []
        any_flagged = False

        if offline:
            clinvar_result = {
                "source": "ClinVar",
                "found": False,
                "summary": "Cached results only",
                "detail": {"assembly": genome_build, "offline": True},
                "error": ""
            }
        else:
            clinvar_result = cls._query_clinvar(chrom, pos_1based, ref, alt, genome_build=genome_build)
            if clinvar_result.get("found"):
                any_flagged = True

        sources.append(clinvar_result)

        return {
            "chrom": chrom,
            "pos": pos_1based,
            "ref": ref,
            "alt": alt,
            "genome_build": genome_build,
            "sources": sources,
            "any_clinically_flagged": any_flagged
        }

    @classmethod
    def _query_clinvar(cls, chrom: str, pos: int, ref: str, alt: str, genome_build: str = "GRCh38") -> dict:
        chrom_num = chrom.replace("chr", "")
        chrpos_field = "chrpos38" if "38" in genome_build else "chrpos37"
        term = f"{chrom_num}[chr] AND {pos}[{chrpos_field}] AND {ref}[allele] AND {alt}[allele]"

        try:
            r = requests.get(
                CLINVAR_ESEARCH,
                params={"db": "clinvar", "term": term, "retmode": "json"},
                timeout=Config.CLINVAR_TIMEOUT_SEC
            )
            r.raise_for_status()
            id_list = r.json().get("esearchresult", {}).get("idlist", [])

            if not id_list:
                return {
                    "source": "ClinVar",
                    "found": False,
                    "summary": "Not found in ClinVar",
                    "detail": {"term": term, "assembly": genome_build},
                    "error": ""
                }

            r2 = requests.get(
                CLINVAR_ESUMMARY,
                params={"db": "clinvar", "id": id_list[0], "retmode": "json"},
                timeout=Config.CLINVAR_TIMEOUT_SEC
            )
            r2.raise_for_status()
            doc = r2.json().get("result", {}).get(id_list[0], {})
            sig = (doc.get("clinical_significance") or {}).get("description", "Unknown significance")
            traits = doc.get("trait_set", [{}])
            condition = traits[0].get("trait_name", "Unspecified condition") if traits else "Unspecified condition"

            return {
                "source": "ClinVar",
                "found": True,
                "summary": f"{sig} ({condition})",
                "detail": {
                    "clinvar_id": id_list[0],
                    "significance": sig,
                    "condition": condition,
                    "title": doc.get("title", ""),
                    "assembly": genome_build
                },
                "error": ""
            }
        except Exception as e:
            logger.warning("ClinVar lookup error for %s:%s%s>%s: %s", chrom, pos, ref, alt, e)
            return {
                "source": "ClinVar",
                "found": False,
                "summary": "Offline (cached results only)",
                "detail": {"term": term, "assembly": genome_build},
                "error": str(e)
            }
