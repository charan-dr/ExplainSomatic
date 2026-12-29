import os
import sys
import logging

from backend.app.config import CORE_DIR, Config
from backend.app.services.annotation_service import AnnotationService

if str(CORE_DIR) not in sys.path:
    sys.path.insert(0, str(CORE_DIR))

import allele_resolver
import annotate
import explain
import report
import variant_caller
import pipeline

logger = logging.getLogger(__name__)


class Objective3Adapter:
    @staticmethod
    def load_pipeline_context(ckpt_path: str = None, bam_path: str = None, ref_path: str = None,
                              arch: str = "fusion", device: str = None):
        """
        Loads PipelineContext using Objective 3's pipeline.load_context.
        Requires native pysam and real indexed BAM/FASTA files.
        """
        if not bam_path or not os.path.exists(bam_path):
            raise FileNotFoundError(f"BAM file not found: {bam_path}")
        if not ref_path or not os.path.exists(ref_path):
            raise FileNotFoundError(f"Reference FASTA file not found: {ref_path}")

        ckpt_path = ckpt_path or Config.DEFAULT_CHECKPOINT_PATH
        return pipeline.load_context(
            ckpt_path=ckpt_path,
            bam_path=bam_path,
            ref_path=ref_path,
            arch=arch,
            device=device
        )

    @staticmethod
    def close_pipeline_context(ctx):
        if ctx:
            pipeline.close_context(ctx)

    @staticmethod
    def process_candidate_site(ctx, chrom: str, pos_0based: int, ref_base: str,
                               genome_build: str = "GRCh38", render_html: bool = False,
                               offline: bool = True):
        """
        Executes full Objective 3 pipeline for one candidate locus without synthetic tensor fallbacks:
        1. variant_caller: real pileup + context tensors + model prediction + calibrated decision
        2. allele_resolver: resolves ALT base and multiallelic flag from BAM reads
        3. explain: Grad-CAM pileup attribution and sequence cross-attention
        4. annotate: assembly-aware ClinVar lookup (if online) and external status
        5. report: builds ReportData and HTML
        """
        # 1. Variant caller forward pass (real BAM + FASTA tensors only)
        call, pileup, ctx_tokens, _ = variant_caller.call_variant_from_site(
            ctx.loaded_model, ctx.bam, ctx.ref, chrom, pos_0based, ref_base
        )

        # 2. Allele resolution (real BAM read bases only)
        allele = allele_resolver.resolve_alt_allele(ctx.bam, chrom, pos_0based, ref_base)
        if not allele.alt:
            allele = allele_resolver.AlleleCall(
                chrom=chrom,
                pos=pos_0based,
                ref=ref_base,
                alt="N",
                depth=allele.depth,
                alt_count=allele.alt_count,
                alt_fraction=allele.alt_fraction,
                is_multiallelic=allele.is_multiallelic,
                second_alt=allele.second_alt,
                second_alt_count=allele.second_alt_count,
            )

        # 3. Explainability pass (Grad-CAM + cross-attention)
        explanation = explain.explain_call(
            ctx.loaded_model.model,
            pileup.unsqueeze(0) if pileup.dim() == 3 else pileup,
            ctx_tokens.unsqueeze(0) if ctx_tokens.dim() == 1 else ctx_tokens
        )

        # 4. External Annotation
        pos_1based = pos_0based + 1
        annotation_dict = AnnotationService.annotate_variant(
            chrom=chrom,
            pos_1based=pos_1based,
            ref=allele.ref,
            alt=allele.alt,
            genome_build=genome_build,
            offline=offline
        )

        source_results = [
            annotate.SourceResult(
                source=s["source"],
                found=s["found"],
                summary=s["summary"],
                detail=s.get("detail", {}),
                error=s.get("error", "")
            ) for s in annotation_dict["sources"]
        ]
        annotation_obj = annotate.AnnotationResult(
            chrom=chrom,
            pos=pos_1based,
            ref=allele.ref,
            alt=allele.alt,
            sources=source_results
        )

        # 5. Build ReportData
        report_data = report.build_report_data(
            allele, call, explanation, annotation_obj, ctx.loaded_model.val_metrics
        )

        rendered_html = report.render_html(report_data, explanation) if render_html else None

        return {
            "report_data": report_data,
            "html": rendered_html,
            "explanation": explanation,
            "call": call,
            "allele": allele,
            "annotation": annotation_dict
        }
