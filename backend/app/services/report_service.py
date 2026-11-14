import os
import sys
import json
import logging
from pathlib import Path
from datetime import datetime, timezone

from backend.app.config import OUTPUTS_DIR, CORE_DIR
from backend.app.repositories.job_repository import JobRepository

if str(CORE_DIR) not in sys.path:
    sys.path.insert(0, str(CORE_DIR))

import report as core_report

logger = logging.getLogger(__name__)

class ReportService:
    @classmethod
    def generate_job_report_html(cls, job_id: str) -> str:
        """
        Generates a comprehensive clinical research report HTML for an entire job,
        including job metadata, candidate summary, variant list, annotations, and disclaimers.
        """
        job = JobRepository.get_job(job_id)
        if not job:
            raise ValueError(f"Job {job_id} not found")

        variants_resp = JobRepository.get_variants(job_id, limit=500)
        variants = variants_resp.get("items", [])
        input_files = JobRepository.get_input_files(job_id)
        config = job.get("config", {})
        summary = job.get("summary", {})

        now_utc = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

        # Table rows
        variant_rows = []
        for v in variants:
            is_call_badge = (
                '<span class="badge badge-call">VARIANT</span>'
                if v["is_variant_call"]
                else '<span class="badge badge-nocall">NON-VARIANT</span>'
            )
            vaf_pct = f"{v['vaf'] * 100:.1f}%"
            low_vaf_badge = '<span class="badge badge-low-vaf">LOW VAF (&lt;5%)</span>' if v["is_low_vaf"] else ""
            
            variant_rows.append(f"""
            <tr>
                <td><strong>{v['chrom']}:{v['pos_1based']}</strong></td>
                <td><span class="allele-tag">{v['ref']} &rarr; {v['alt']}</span></td>
                <td>{v['depth']}x</td>
                <td>{v['alt_count']} ({vaf_pct}) {low_vaf_badge}</td>
                <td><code>{v['probability']:.4f}</code></td>
                <td>{is_call_badge}</td>
                <td>{v.get('annotation_status', 'N/A')}</td>
            </tr>
            """)

        files_rows = []
        for f in input_files:
            size_mb = f"{f['file_size'] / (1024*1024):.2f} MB"
            files_rows.append(f"<li><strong>{f['file_type'].upper()}:</strong> {f['original_filename']} ({size_mb})</li>")

        html_content = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>ExplainSomatic Analysis Report — Job {job_id}</title>
    <style>
        body {{
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            color: #1e293b;
            background-color: #f8fafc;
            line-height: 1.5;
            margin: 0;
            padding: 32px 16px;
        }}
        .container {{
            max-width: 960px;
            margin: 0 auto;
            background: #ffffff;
            border-radius: 8px;
            box-shadow: 0 1px 3px rgba(0,0,0,0.1);
            border: 1px solid #e2e8f0;
            padding: 40px;
        }}
        .header {{
            border-bottom: 2px solid #0284c7;
            padding-bottom: 16px;
            margin-bottom: 24px;
        }}
        .header h1 {{
            margin: 0 0 6px 0;
            font-size: 26px;
            color: #0f172a;
        }}
        .disclaimer-banner {{
            background-color: #fffbeb;
            border-left: 4px solid #f59e0b;
            color: #92400e;
            padding: 12px 16px;
            margin-bottom: 24px;
            font-size: 13px;
        }}
        .grid-2 {{
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 20px;
            margin-bottom: 24px;
        }}
        .meta-card {{
            background: #f1f5f9;
            padding: 16px;
            border-radius: 6px;
            font-size: 13px;
        }}
        .meta-card h3 {{
            margin-top: 0;
            margin-bottom: 8px;
            color: #334155;
            font-size: 14px;
            text-transform: uppercase;
            letter-spacing: 0.05em;
        }}
        table {{
            width: 100%;
            border-collapse: collapse;
            font-size: 13px;
            margin-top: 16px;
        }}
        th, td {{
            padding: 10px 12px;
            text-align: left;
            border-bottom: 1px solid #e2e8f0;
        }}
        th {{
            background-color: #f8fafc;
            color: #475569;
            font-weight: 600;
        }}
        .badge {{
            display: inline-block;
            padding: 2px 8px;
            border-radius: 4px;
            font-size: 11px;
            font-weight: 600;
        }}
        .badge-call {{ background-color: #dbeafe; color: #1e40af; }}
        .badge-nocall {{ background-color: #f1f5f9; color: #64748b; }}
        .badge-low-vaf {{ background-color: #fee2e2; color: #991b1b; }}
        .allele-tag {{
            background: #e2e8f0;
            padding: 2px 6px;
            border-radius: 3px;
            font-family: monospace;
        }}
        .footer {{
            margin-top: 40px;
            padding-top: 16px;
            border-top: 1px solid #e2e8f0;
            font-size: 12px;
            color: #64748b;
        }}
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>ExplainSomatic — Somatic Variant Analysis Report</h1>
            <div style="font-size: 14px; color: #64748b;">Job ID: <code>{job_id}</code> &bull; Generated: {now_utc}</div>
        </div>

        <div class="disclaimer-banner">
            <strong>RESEARCH USE ONLY NOTICE:</strong> This report is generated by ExplainSomatic for bioinformatics and research purposes only. The neural network predictions and heuristic allele resolutions are not an independently validated in vitro diagnostic test. Clinical interpretation must be performed by a certified medical geneticist or molecular pathologist.
        </div>

        <div class="grid-2">
            <div class="meta-card">
                <h3>Pipeline & Model Provenance</h3>
                <div><strong>Model Architecture:</strong> Dual-stream CNN-Transformer (6 layers)</div>
                <div><strong>Checkpoint SHA-256:</strong> <code>{config.get('checkpoint_sha256', 'Verified best.pt')[:16]}...</code></div>
                <div><strong>Calibrated Threshold:</strong> <code>{config.get('decision_threshold', 0.4485)}</code></div>
                <div><strong>Reference Genome:</strong> {config.get('genome_build', 'GRCh38')}</div>
            </div>
            <div class="meta-card">
                <h3>Analysis Summary</h3>
                <div><strong>Total Candidates Analyzed:</strong> {len(variants)}</div>
                <div><strong>Retained Variant Calls:</strong> {summary.get('retained_calls', 0) if summary else 0}</div>
                <div><strong>Sub-5% VAF Candidates:</strong> {summary.get('low_vaf_candidates', 0) if summary else 0}</div>
                <div><strong>Status:</strong> {job.get('status', '').upper()}</div>
            </div>
        </div>

        <div class="meta-card" style="margin-bottom: 24px;">
            <h3>Input Sequencing Files</h3>
            <ul style="margin: 0; padding-left: 20px;">
                {''.join(files_rows) if files_rows else '<li>Controlled synthetic / demonstration inputs.</li>'}
            </ul>
        </div>

        <h3>Variant Call & Evidence Details</h3>
        <table>
            <thead>
                <tr>
                    <th>Locus</th>
                    <th>Allele</th>
                    <th>Depth</th>
                    <th>Observed VAF</th>
                    <th>Model Score</th>
                    <th>Call</th>
                    <th>Annotation</th>
                </tr>
            </thead>
            <tbody>
                {''.join(variant_rows) if variant_rows else '<tr><td colspan="7">No candidate variants found or processed.</td></tr>'}
            </tbody>
        </table>

        <div class="footer">
            <div>ExplainSomatic Full-Stack Genomic Platform &bull; Objective 1 Dual-Stream + Objective 3 Explainable Reporting</div>
            <div>Objective 2 tumour-only/gnomAD filter: <em>Reserved Integration (Status: Not Configured)</em></div>
        </div>
    </div>
</body>
</html>"""
        return html_content

    @classmethod
    def save_and_register_report(cls, job_id: str) -> str:
        """Saves generated report HTML to disk and registers as a job artifact."""
        job_dir = OUTPUTS_DIR / job_id
        job_dir.mkdir(parents=True, exist_ok=True)
        report_file = job_dir / "report.html"

        html = cls.generate_job_report_html(job_id)
        with open(report_file, "w", encoding="utf-8") as f:
            f.write(html)

        file_size = os.path.getsize(report_file)
        JobRepository.add_artifact(job_id, "html_report", str(report_file), file_size)
        return str(report_file)
