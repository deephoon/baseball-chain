"""MotionBERT 3D 자세 모델을 브라우저용 ONNX(8비트)로 바꿉니다. 결과: public/models/motionbert-full-q8.onnx

준비(한 번):
  git clone https://huggingface.co/walterzhu/MotionBERT /tmp/MotionBERT   # 코드 Apache-2.0
  pip install torch onnx onnxruntime  (CPU판이면 충분)
실행:
  python pipeline/model/export_motionbert.py /tmp/MotionBERT

가중치: checkpoint/pose3d/FT_MB_release_MB_ft_h36m/best_epoch.bin (Human3.6M 학습 = 비상업 연구용).
좌우 반전 평균(flip)을 모델 안에 넣습니다. 입력 x [1, F, 17, 3](H36M 순서, [-1, 1] 좌표 + 신뢰도), 출력 y [1, F, 17, 3], F ≤ 243.
"""
import sys
from functools import partial

import torch
import torch.nn as nn

root = sys.argv[1]
sys.path.insert(0, root)
from lib.model.DSTformer import DSTformer  # noqa: E402

m = DSTformer(dim_in=3, dim_out=3, dim_feat=512, dim_rep=512, depth=5, num_heads=8, mlp_ratio=2,
              norm_layer=partial(nn.LayerNorm, eps=1e-6), maxlen=243, num_joints=17, att_fuse=True)
ck = torch.load(f"{root}/checkpoint/pose3d/FT_MB_release_MB_ft_h36m/best_epoch.bin", map_location="cpu", weights_only=False)
m.load_state_dict({k.replace("module.", ""): v for k, v in ck["model_pos"].items()}, strict=True)
m.eval()

perm = list(range(17))
for a, b in zip([4, 5, 6, 11, 12, 13], [1, 2, 3, 14, 15, 16]):
    perm[a], perm[b] = b, a


class Flip(nn.Module):
    def __init__(self, m):
        super().__init__()
        self.m = m
        self.register_buffer("perm", torch.tensor(perm))
        self.register_buffer("sx", torch.tensor([-1.0, 1.0, 1.0]))

    def forward(self, x):
        xf = x[:, :, self.perm, :] * self.sx
        y = self.m(torch.cat([x, xf], 0))
        return (y[0:1] + y[1:2][:, :, self.perm, :] * self.sx) / 2


out = "public/models/motionbert-full.onnx"
torch.onnx.export(Flip(m).eval(), (torch.randn(1, 150, 17, 3),), out, input_names=["x"], output_names=["y"],
                  dynamic_axes={"x": {1: "F"}, "y": {1: "F"}}, opset_version=17, dynamo=False)

from onnxruntime.quantization import QuantType, quantize_dynamic  # noqa: E402

quantize_dynamic(out, "public/models/motionbert-full-q8.onnx", weight_type=QuantType.QInt8)
print("done: public/models/motionbert-full-q8.onnx (fp32 파일은 지워도 됩니다)")
