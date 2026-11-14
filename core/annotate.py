"""
annotate.py
------------
Objective 3's spec (survey Section 9, Objective 3) calls for annotating
every variant against ClinVar, OncoKB, and COSMIC. The three are not
equally reachable right now, and pretending otherwise would just produce
silently-wrong report fields later, so this is built as one interface
(`Annotator.lookup`) with three implementations of very different maturity:

  - ClinVarAnnotator: REAL, working now. NCBI's E-utilities ClinVar API is
    public and needs no key -- esearch to find the record for a chrom:pos
    ref/alt, esummary to pull its clinical significance and condition text.
  - CosmicAnnotator: STUB. COSMIC's API requires a registered account and a
    licensed data download/API token (https://cancer.sanger.ac.uk/cosmic) --
    the project doesn't have one yet. Implemented against the same
    interface so the moment credentials exist, only _query() needs filling
    in; nothing in report.py or pipeline.py has to change.
  - OncoKBAnnotator: STUB, same reasoning -- OncoKB's API is also key-gated
    (https://www.oncokb.org/account/register).

annotate_variant() runs every configured annotator and never lets one
source's failure (network error, missing key, no match) block the others --
a report with two of three sources filled in is still useful; a report that
crashes because COSMIC isn't keyed yet is not.
"""

from dataclasses import dataclass, field, asdict

import requests

CLINVAR_ESEARCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
CLINVAR_ESUMMARY = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi"
REQUEST_TIMEOUT_SEC = 8


@dataclass
class SourceResult:
    source: str
    found: bool
    summary: str = ""              # one short clinician-readable line
    detail: dict = field(default_factory=dict)
    error: str = ""                 # set when the lookup itself failed (network, no key, etc.)

    def to_dict(self):
        return asdict(self)


@dataclass
class AnnotationResult:
    chrom: str
    pos: int           # 1-based, matches AlleleCall.variant_key()'s convention
    ref: str
    alt: str
    sources: list       # list[SourceResult]

    def to_dict(self):
        d = asdict(self)
        return d

    def any_clinically_flagged(self):
        """True if any source returned a hit -- used by report.py to decide
        whether to show a prominent clinical-significance banner."""
        return any(s.found for s in self.sources)


class Annotator:
    """Common interface. Every concrete annotator takes a chrom/pos/ref/alt
    (1-based pos, standard VCF-style coordinates, as opposed to the 0-based
    convention used internally by candidate_generation.py / real_data.py --
    this boundary is exactly where AlleleCall.variant_key() does the +1)."""
    name = "base"

    def lookup(self, chrom, pos, ref, alt):
        raise NotImplementedError


class ClinVarAnnotator(Annotator):
    name = "ClinVar"

    def lookup(self, chrom, pos, ref, alt):
        chrom_num = chrom.replace("chr", "")
        term = f"{chrom_num}[chr] AND {pos}[chrpos37] AND {ref}[allele] AND {alt}[allele]"
        try:
            r = requests.get(CLINVAR_ESEARCH,
                              params={"db": "clinvar", "term": term, "retmode": "json"},
                              timeout=REQUEST_TIMEOUT_SEC)
            r.raise_for_status()
            ids = r.json().get("esearchresult", {}).get("idlist", [])
            if not ids:
                return SourceResult(source=self.name, found=False,
                                     summary="Not found in ClinVar.")

            r2 = requests.get(CLINVAR_ESUMMARY,
                               params={"db": "clinvar", "id": ids[0], "retmode": "json"},
                               timeout=REQUEST_TIMEOUT_SEC)
            r2.raise_for_status()
            doc = r2.json().get("result", {}).get(ids[0], {})
            sig = (doc.get("clinical_significance") or {}).get("description", "unknown significance")
            condition = doc.get("trait_set", [{}])[0].get("trait_name", "unspecified condition") \
                if doc.get("trait_set") else "unspecified condition"
            return SourceResult(source=self.name, found=True,
                                 summary=f"ClinVar: {sig} ({condition})",
                                 detail={"clinvar_id": ids[0], "significance": sig, "condition": condition})
        except requests.RequestException as e:
            return SourceResult(source=self.name, found=False, error=str(e),
                                 summary="ClinVar lookup failed (network error) -- not a negative result, "
                                         "just unavailable.")


class CosmicAnnotator(Annotator):
    """STUB -- COSMIC requires a licensed account/API token the project does
    not have yet. Returns a clearly-labelled not-configured result instead
    of silently pretending to have checked. Once a token exists, implement
    _query() against COSMIC's API/download and nothing else needs to change."""
    name = "COSMIC"

    def __init__(self, api_token=None):
        self.api_token = api_token

    def lookup(self, chrom, pos, ref, alt):
        if not self.api_token:
            return SourceResult(source=self.name, found=False,
                                 summary="COSMIC not configured (requires a licensed API token).",
                                 error="no_api_token")
        return self._query(chrom, pos, ref, alt)

    def _query(self, chrom, pos, ref, alt):
        raise NotImplementedError("Fill in once a COSMIC API token is available.")


class OncoKBAnnotator(Annotator):
    """STUB -- same situation as COSMIC: OncoKB's API is key-gated
    (free for academic use, but still requires registration)."""
    name = "OncoKB"

    def __init__(self, api_token=None):
        self.api_token = api_token

    def lookup(self, chrom, pos, ref, alt):
        if not self.api_token:
            return SourceResult(source=self.name, found=False,
                                 summary="OncoKB not configured (requires a free academic API token).",
                                 error="no_api_token")
        return self._query(chrom, pos, ref, alt)

    def _query(self, chrom, pos, ref, alt):
        raise NotImplementedError("Fill in once an OncoKB API token is available.")


DEFAULT_ANNOTATORS = [ClinVarAnnotator(), CosmicAnnotator(), OncoKBAnnotator()]


def annotate_variant(chrom, pos_1based, ref, alt, annotators=None):
    annotators = annotators if annotators is not None else DEFAULT_ANNOTATORS
    results = []
    for a in annotators:
        try:
            results.append(a.lookup(chrom, pos_1based, ref, alt))
        except Exception as e:  # an annotator misbehaving should never take the whole report down
            results.append(SourceResult(source=getattr(a, "name", "unknown"), found=False, error=str(e)))
    return AnnotationResult(chrom=chrom, pos=pos_1based, ref=ref, alt=alt, sources=results)


if __name__ == "__main__":
    # Smoke test of the parts that don't need network/keys: the stub
    # annotators, and the aggregator's error isolation.
    result = annotate_variant("chr21", 15043201, "G", "A",
                               annotators=[CosmicAnnotator(), OncoKBAnnotator()])
    for s in result.sources:
        print(s)
    assert all(not s.found for s in result.sources)
    assert all(s.error == "no_api_token" for s in result.sources)
    print("OK: stub annotators report 'not configured' rather than failing silently")
    print("any_clinically_flagged:", result.any_clinically_flagged())
