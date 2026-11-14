class Objective2Adapter:
    """
    Reserved adapter for Objective 2 (Tumour-only & Low-VAF somatic mutation caller).
    Maintains clean interface boundaries awaiting model integration without fabricating
    unverified metrics or weights.
    """

    @staticmethod
    def get_status() -> dict:
        """Returns truthful implementation and readiness status."""
        return {
            "objective": "Objective 2 — Tumour-only & Low-VAF Calling",
            "status": "not_configured",
            "is_ready": False,
            "description": "Reserved workspace for tumour-only calling and gnomAD South Asian population frequency filtering. Implementation is currently awaiting model delivery.",
            "planned_features": [
                "Tumour-only pileup filtering",
                "gnomAD South Asian population frequency filtering",
                "Sub-5% VAF somatic candidate recovery",
                "Matched-normal ablation support"
            ],
            "known_gaps": [
                "gnomAD South Asian filter not yet implemented in repository",
                "Low-VAF validation set requires multi-chromosome data (chr20/chr21)",
                "Model weights and calibration for tumour-only mode not yet supplied"
            ]
        }

    @staticmethod
    def validate_configuration(config: dict) -> dict:
        """Validates configuration for Objective 2 when enabled in the future."""
        return {
            "valid": False,
            "errors": [
                "Objective 2 adapter is not configured. Analysis cannot be executed until the model and population frequency filters are integrated."
            ]
        }

    @staticmethod
    def get_capabilities() -> dict:
        """Returns supported analysis capabilities."""
        return {
            "supports_tumour_only": False,
            "supports_gnomad_south_asian": False,
            "supports_matched_normal": False,
            "min_supported_vaf": None,
            "status": "not_configured"
        }

    @staticmethod
    def run_analysis(input_data, config: dict):
        """Raises NotImplementedError to prevent presenting mock outputs as real."""
        raise NotImplementedError(
            "Objective 2 model integration is not configured. The application does not present fabricated results."
        )
