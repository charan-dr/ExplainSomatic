import os
import sys
import torch
import torch.nn.functional as F
from backend.app.config import CORE_DIR, Config
from backend.app.services.checkpoint_service import CheckpointService

if str(CORE_DIR) not in sys.path:
    sys.path.insert(0, str(CORE_DIR))

class Objective1Adapter:
    @staticmethod
    def get_loaded_model(ckpt_path=None, arch="fusion", transformer_layers=6, device=None):
        return CheckpointService.load_model_for_inference(
            ckpt_path=ckpt_path,
            arch=arch,
            transformer_layers=transformer_layers,
            device=device
        )

    @staticmethod
    def run_inference(model, pileup_tensor, ctx_tokens_tensor, device=None):
        """
        Runs forward pass on batch or single tensors with torch.inference_mode.
        pileup: (batch, 5, 64, 21) or (5, 64, 21)
        ctx_tokens: (batch, 301) or (301,)
        """
        if device is None:
            device = next(model.parameters()).device

        if pileup_tensor.dim() == 3:
            pileup_tensor = pileup_tensor.unsqueeze(0)
        if ctx_tokens_tensor.dim() == 1:
            ctx_tokens_tensor = ctx_tokens_tensor.unsqueeze(0)

        pileup_tensor = pileup_tensor.to(device)
        ctx_tokens_tensor = ctx_tokens_tensor.to(device)

        with torch.inference_mode():
            logit = model(pileup_tensor, ctx_tokens_tensor)
            prob = torch.sigmoid(logit)

        return {
            "logits": logit.cpu().tolist(),
            "probabilities": prob.cpu().tolist()
        }

    @staticmethod
    def compute_gradcam(model, pileup_tensor, ctx_tokens_tensor, target_class=1):
        """
        Computes Grad-CAM over Stream A's feature map with corrected target_class handling:
        target_class=1: Variant evidence (score = +logit)
        target_class=0: Reference / negative evidence (score = -logit)
        """
        device = next(model.parameters()).device
        model.eval()

        if pileup_tensor.dim() == 3:
            pileup_tensor = pileup_tensor.unsqueeze(0)
        if ctx_tokens_tensor.dim() == 1:
            ctx_tokens_tensor = ctx_tokens_tensor.unsqueeze(0)

        pileup = pileup_tensor.clone().to(device).requires_grad_(False)
        ctx = ctx_tokens_tensor.to(device)

        logit = model(pileup, ctx)
        feat_map = model.stream_a.last_feature_map
        feat_map.retain_grad()

        # Corrected target class handling
        score = logit.sum() if target_class == 1 else -logit.sum()
        model.zero_grad()
        score.backward(retain_graph=False)

        grads = feat_map.grad
        weights = grads.mean(dim=(2, 3), keepdim=True)
        cam = F.relu((weights * feat_map).sum(dim=1))[0]
        cam = cam - cam.min()
        if cam.max() > 0:
            cam = cam / cam.max()

        return cam.detach().cpu()
