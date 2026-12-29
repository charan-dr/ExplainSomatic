#!/usr/bin/env bash
set -e
cd /root/seqc2_work

echo "=== Step 1: GRCh38.d1.vd1.fa ==="
if [ ! -f GRCh38.d1.vd1.fa.fai ]; then
  if [ ! -f GRCh38.d1.vd1.fa ]; then
    for i in $(seq 1 30); do
      curl -L -C - --connect-timeout 15 --speed-limit 1000 --speed-time 20 -sS -o GRCh38.d1.vd1.fa.tar.gz "https://api.gdc.cancer.gov/data/254f697d-310d-4d7d-a27b-27fbf767a834" && break || { echo "Retry curl $i"; sleep 2; }
    done
    tar -xzf GRCh38.d1.vd1.fa.tar.gz
  fi
  samtools faidx GRCh38.d1.vd1.fa
fi

echo "=== Step 2: HCC1395 chr21 BAM ==="
if [ ! -f HCC1395_tumor_chr21.bam.bai ]; then
  for i in $(seq 1 10); do
    samtools view -@ 4 -b "https://ftp-trace.ncbi.nlm.nih.gov/ReferenceSamples/seqc/Somatic_Mutation_WG/data/WGS/WGS_IL_T_1.bwa.dedup.bam" chr21 -o HCC1395_tumor_chr21.bam && samtools quickcheck HCC1395_tumor_chr21.bam && break || { echo "Retry bam $i"; sleep 3; }
  done
  samtools index -@ 4 HCC1395_tumor_chr21.bam
fi

echo "=== Step 3: Run precompute_chr21.py ==="
cd "/mnt/c/Users/CHARAN D R/Downloads/explain somatic"
/root/seqc2_venv/bin/python scripts/precompute_chr21.py \
  --bam /root/seqc2_work/HCC1395_tumor_chr21.bam \
  --ref /root/seqc2_work/GRCh38.d1.vd1.fa \
  --truth_vcf /root/seqc2_work/seqc2_truth.vcf.gz \
  --regions_bed /root/seqc2_work/High-Confidence_Regions_v1.2.bed \
  --ckpt data/checkpoints/best.pt \
  --out_json data/precomputed/chr21_run.json \
  --work_dir /root/seqc2_work \
  --sample_size 200 \
  --seed 42
