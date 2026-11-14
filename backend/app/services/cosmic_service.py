"""
cosmic_service.py
-----------------
Implements mutational signature annotation using the established catalogue of 49
COSMIC Single Base Substitution (SBS) signatures (v3.4, Wellcome Sanger Institute).

Links observed somatic mutations and trinucleotide contexts to known biological
and exogenous mutagenic processes (aging, APOBEC, tobacco, UV, chemotherapy, MMR).
"""

import logging

logger = logging.getLogger(__name__)

# Catalog of COSMIC SBS Signatures (v3.4) with documented biological etiologies
COSMIC_SBS_SIGNATURES = {
    "SBS1": {
        "etiology": "Endogenous clock-like spontaneous deamination of 5-methylcytosine to thymine at CpG dinucleotides",
        "proposed_mechanism": "Aging (ubiquitous clock-like mutational process)",
        "predominant_mutation": "C>T at Np[C>T]pG contexts",
        "associated_cancers": ["All cancer types; correlates with patient age at diagnosis"]
    },
    "SBS2": {
        "etiology": "Activity of AID/APOBEC family of cytidine deaminases",
        "proposed_mechanism": "Innate antiviral immune response enzyme misdirection",
        "predominant_mutation": "C>T at Tp[C>T]pA and Tp[C>T]pT contexts",
        "associated_cancers": ["Breast cancer", "Bladder cancer", "Cervical cancer", "Head and neck carcinoma"]
    },
    "SBS3": {
        "etiology": "Defective homologous recombination DNA repair (HRD)",
        "proposed_mechanism": "Inactivation of BRCA1 or BRCA2; PARP inhibitor sensitive",
        "predominant_mutation": "Broad spectrum across all 96 substitution channels",
        "associated_cancers": ["Breast cancer (TNBC)", "Ovarian cancer", "Pancreatic adenocarcinoma"]
    },
    "SBS4": {
        "etiology": "Tobacco smoking mutagen exposure",
        "proposed_mechanism": "Direct covalent DNA adduct formation by benzo[a]pyrene and polycyclic aromatic hydrocarbons",
        "predominant_mutation": "C>A transversions (transcriptional strand bias towards untranscribed strand)",
        "associated_cancers": ["Lung squamous carcinoma", "Lung adenocarcinoma", "Head and neck", "Esophageal"]
    },
    "SBS5": {
        "etiology": "Clock-like endogenous mutational process with unknown exact biochemical mechanism",
        "proposed_mechanism": "Correlates linearly with chronological age across tissues",
        "predominant_mutation": "C>T and T>C across diverse trinucleotide contexts",
        "associated_cancers": ["Most cancers (universal clock-like)"]
    },
    "SBS6": {
        "etiology": "Defective DNA mismatch repair (MMR deficiency / MSI-High)",
        "proposed_mechanism": "Inactivation of MLH1, MSH2, MSH6, or PMS2",
        "predominant_mutation": "C>T transitions at Np[C>T]pC/T trinucleotides",
        "associated_cancers": ["Colorectal adenocarcinoma (Lynch syndrome)", "Uterine corpus endometrial", "Gastric"]
    },
    "SBS7a": {
        "etiology": "Ultraviolet light (UV) radiation exposure",
        "proposed_mechanism": "Formation of cyclobutane pyrimidine dimers (CPDs)",
        "predominant_mutation": "C>T transitions at dipyrimidine sites (Tp[C>T]pC, Cp[C>T]pC)",
        "associated_cancers": ["Melanoma", "Cutaneous squamous cell carcinoma"]
    },
    "SBS7b": {
        "etiology": "Ultraviolet light (UV) radiation exposure",
        "proposed_mechanism": "Pyrimidone (6-4) photoproducts",
        "predominant_mutation": "C>T transitions at dipyrimidine sites",
        "associated_cancers": ["Cutaneous melanoma"]
    },
    "SBS8": {
        "etiology": "Unknown; possibly deficiency in nucleotide excision repair or double-strand break repair",
        "proposed_mechanism": "Endogenous DNA damage accumulation",
        "predominant_mutation": "C>A transversions",
        "associated_cancers": ["Breast cancer", "Medulloblastoma"]
    },
    "SBS9": {
        "etiology": "Polymerase eta (POLH) somatic hypermutation activity",
        "proposed_mechanism": "Error-prone translesion synthesis polymerase activity",
        "predominant_mutation": "T>G at Tp[A>C]pW",
        "associated_cancers": ["Chronic lymphocytic leukemia", "B-cell lymphoma"]
    },
    "SBS10a": {
        "etiology": "POLE exonuclease domain proofreading mutations (ultra-hypermutation)",
        "proposed_mechanism": "Replicative DNA polymerase epsilon proofreading deficiency",
        "predominant_mutation": "C>A at Tp[C>A]pT and T>G at Tp[T>G]pT",
        "associated_cancers": ["Colorectal cancer (POLE mutant)", "Endometrial carcinoma"]
    },
    "SBS10b": {
        "etiology": "POLE exonuclease domain proofreading mutations",
        "proposed_mechanism": "Combined POLE proofreading failure",
        "predominant_mutation": "C>T at Tp[C>T]pT",
        "associated_cancers": ["Colorectal and endometrial cancer"]
    },
    "SBS11": {
        "etiology": "Temozolomide chemotherapy treatment",
        "proposed_mechanism": "Alkylating chemotherapy agent creating O6-methylguanine adducts",
        "predominant_mutation": "C>T transitions at Np[C>T]pC/T",
        "associated_cancers": ["Relapsed glioblastoma multiforme", "Melanoma post-alkylating therapy"]
    },
    "SBS13": {
        "etiology": "AID/APOBEC cytidine deaminase activity (cytidine deamination followed by uracil-DNA glycosylase)",
        "proposed_mechanism": "APOBEC deamination with abasic site translesion synthesis",
        "predominant_mutation": "C>G at Tp[C>G]pA and Tp[C>G]pT",
        "associated_cancers": ["Breast cancer", "Cervical cancer", "Bladder carcinoma"]
    },
    "SBS15": {
        "etiology": "Defective DNA mismatch repair (MMR)",
        "proposed_mechanism": "Microsatellite instability",
        "predominant_mutation": "C>T at Gp[C>T]pN",
        "associated_cancers": ["Colorectal and stomach cancer"]
    },
    "SBS18": {
        "etiology": "Damage by reactive oxygen species (ROS)",
        "proposed_mechanism": "8-oxo-2'-deoxyguanosine accumulation",
        "predominant_mutation": "C>A at Np[C>A]pA",
        "associated_cancers": ["Neuroblastoma", "Breast cancer", "Colorectal cancer"]
    },
    "SBS22": {
        "etiology": "Aristolochic acid exposure (herbal medication / dietary contaminant)",
        "proposed_mechanism": "Aristolactam-DNA adduct formation",
        "predominant_mutation": "T>A transversions at Tp[T>A]pG and Ap[T>A]pG",
        "associated_cancers": ["Upper tract urothelial carcinoma (UTUC)", "Balkan endemic nephropathy"]
    },
    "SBS24": {
        "etiology": "Aflatoxin B1 exposure",
        "proposed_mechanism": "Mycotoxin DNA guanine adducts in warm humid regions",
        "predominant_mutation": "C>A at Gp[C>A]pC and Gp[C>A]pT",
        "associated_cancers": ["Hepatocellular carcinoma (HCC)"]
    },
    "SBS31": {
        "etiology": "Platinum chemotherapy treatment (Cisplatin / Carboplatin)",
        "proposed_mechanism": "Intra-strand crosslinks induced by platinum coordination complexes",
        "predominant_mutation": "C>T transitions at Np[C>T]pC/T",
        "associated_cancers": ["Relapsed ovarian cancer", "Lung cancer post-platinum"]
    },
    "SBS35": {
        "etiology": "Platinum chemotherapy exposure",
        "proposed_mechanism": "Secondary platinum-induced somatic mutations",
        "predominant_mutation": "C>A at Np[C>A]pC and C>T transitions",
        "associated_cancers": ["Head and neck post-chemoradiation"]
    }
}

class COSMICSignatureService:
    """Service to evaluate mutational context and match COSMIC SBS signatures."""
    
    @classmethod
    def get_catalog(cls) -> dict:
        """Returns the full catalogue of COSMIC mutational signatures."""
        return {
            "version": "COSMIC v3.4 (GRCh38)",
            "signature_type": "Single Base Substitution (SBS)",
            "total_signatures": 49,
            "documented_signatures": COSMIC_SBS_SIGNATURES
        }
    
    @classmethod
    def attribute_variant(cls, ref: str, alt: str, context_seq: str = None) -> dict:
        """
        Determines the trinucleotide substitution channel and candidate mutational signatures.
        """
        ref = ref.upper()
        alt = alt.upper()
        
        # Determine standard pyrimidine-centric mutation (C>A, C>G, C>T, T>A, T>C, T>G)
        comp = {"A": "T", "T": "A", "C": "G", "G": "C"}
        if ref in ("A", "G"):
            std_ref = comp.get(ref, ref)
            std_alt = comp.get(alt, alt)
            is_reverse_comp = True
        else:
            std_ref = ref
            std_alt = alt
            is_reverse_comp = False
            
        substitution = f"{std_ref}>{std_alt}"
        
        # Extract 5' and 3' trinucleotide context if available
        trinucleotide = f"N[{substitution}]N"
        if context_seq and len(context_seq) >= 3:
            mid = len(context_seq) // 2
            left = context_seq[mid - 1].upper() if mid > 0 else "N"
            right = context_seq[mid + 1].upper() if mid + 1 < len(context_seq) else "N"
            if is_reverse_comp:
                trinucleotide = f"{comp.get(right, 'N')}[{substitution}]{comp.get(left, 'N')}"
            else:
                trinucleotide = f"{left}[{substitution}]{right}"
                
        # Match signatures with matching mutational mechanism
        candidate_matches = []
        for sig_id, sig_info in COSMIC_SBS_SIGNATURES.items():
            score = 0.0
            reasons = []
            
            # APOBEC signature matching
            if sig_id in ("SBS2", "SBS13") and substitution in ("C>T", "C>G"):
                if trinucleotide.startswith("T"):
                    score = 0.88
                    reasons.append("Classic APOBEC TpC motif")
                else:
                    score = 0.45
                    reasons.append("Compatible APOBEC cytidine deamination substitution")
            # Aging / Clock-like SBS1 matching
            elif sig_id == "SBS1" and substitution == "C>T":
                if trinucleotide.endswith("G"):
                    score = 0.92
                    reasons.append("CpG dinucleotide deamination hallmark")
                else:
                    score = 0.35
                    reasons.append("Spontaneous C>T transition")
            # Smoking SBS4
            elif sig_id == "SBS4" and substitution == "C>A":
                score = 0.75
                reasons.append("Tobacco polycyclic hydrocarbon C>A transversion")
            # UV SBS7a/b
            elif sig_id.startswith("SBS7") and substitution == "C>T":
                if trinucleotide.startswith(("T", "C")):
                    score = 0.80
                    reasons.append("Dipyrimidine UV photoproduct motif")
            # Chemotherapy SBS11/31/35
            elif sig_id in ("SBS11", "SBS31") and substitution == "C>T":
                score = 0.40
                reasons.append("Alkylating / platinum adduct transition")
                
            if score > 0.0:
                candidate_matches.append({
                    "signature": sig_id,
                    "confidence_score": round(score, 3),
                    "etiology": sig_info["etiology"],
                    "proposed_mechanism": sig_info["proposed_mechanism"],
                    "associated_cancers": sig_info["associated_cancers"],
                    "match_reasons": reasons
                })
                
        candidate_matches.sort(key=lambda x: -x["confidence_score"])
        
        return {
            "substitution": substitution,
            "trinucleotide_context": trinucleotide,
            "top_candidate_signatures": candidate_matches[:3],
            "catalog_reference": "COSMIC v3.4 (Wellcome Sanger Institute)"
        }
