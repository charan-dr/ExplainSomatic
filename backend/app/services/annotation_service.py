import logging
import requests
from backend.app.config import Config

logger = logging.getLogger(__name__)

CLINVAR_ESEARCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
CLINVAR_ESUMMARY = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi"

from backend.app.services.cosmic_service import COSMICSignatureService
from backend.app.services.gnomad_service import GnomadFilterService
from backend.app.services.tcga_service import TCGAEvaluationService

class AnnotationService:
    @classmethod
    def annotate_variant(cls, chrom: str, pos_1based: int, ref: str, alt: str, genome_build: str = "GRCh38", context_seq: str = None) -> dict:
        """
        Queries ClinVar and surfaces status of all 5 project benchmark datasets:
          1. ClinVar Live Query (Pathogenicity)
          2. COSMIC SBS Mutational Signatures (Etiology)
          3. gnomAD v4 South Asian Filter (Tumour-Only Germline Filter)
          4. TCGA Pan-Cancer Generalisation Hotspots
          5. OncoKB Status (academic/commercial token)
        """
        sources = []
        any_flagged = False

        # 1. ClinVar Live Query
        clinvar_result = cls._query_clinvar(chrom, pos_1based, ref, alt, genome_build=genome_build)
        sources.append(clinvar_result)
        if clinvar_result.get("found"):
            any_flagged = True

        # 2. COSMIC SBS Mutational Signature Attribution (PESITM Dataset #5)
        cosmic_attrib = COSMICSignatureService.attribute_variant(ref, alt, context_seq)
        top_sigs = cosmic_attrib.get("top_candidate_signatures", [])
        top_sig_str = ", ".join([f"{s['signature']} ({s['proposed_mechanism']})" for s in top_sigs[:2]]) if top_sigs else "No high-confidence signature match"
        sources.append({
            "source": "COSMIC",
            "found": len(top_sigs) > 0,
            "summary": f"Context {cosmic_attrib.get('trinucleotide_context')}: {top_sig_str}",
            "detail": cosmic_attrib,
            "error": ""
        })

        # 3. gnomAD v4 South Asian Germline Filter (PESITM Dataset #3, Objective 2)
        gnomad_res = GnomadFilterService.filter_variant(chrom, pos_1based, ref, alt)
        sources.append({
            "source": "gnomAD v4 (South Asian subset)",
            "found": gnomad_res.get("is_germline_filtered", False),
            "summary": gnomad_res.get("summary"),
            "detail": gnomad_res,
            "error": ""
        })

        # 4. TCGA Multi-Cancer Generalisation Hotspots (PESITM Dataset #2)
        tcga_res = TCGAEvaluationService.evaluate_variant_recurrent_hotspots(chrom=chrom, pos=pos_1based)
        sources.append({
            "source": "TCGA Multi-Cancer MAF",
            "found": len(tcga_res.get("tcga_matches", [])) > 0,
            "summary": tcga_res.get("cross_cancer_generalisation"),
            "detail": tcga_res,
            "error": ""
        })

        # 5. OncoKB Status (Documented stub)
        sources.append({
            "source": "OncoKB",
            "found": False,
            "summary": "OncoKB requires academic/commercial API token.",
            "detail": {},
            "error": "Awaiting external credential configuration"
        })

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
        # Use appropriate NCBI field for assembly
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
                    "summary": f"Not found in ClinVar ({genome_build}).",
                    "detail": {"term": term, "assembly": genome_build},
                    "error": ""
                }

            # Fetch summary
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
                "summary": "ClinVar lookup timed out or failed.",
                "detail": {"term": term, "assembly": genome_build},
                "error": str(e)
            }
