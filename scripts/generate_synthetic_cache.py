import os
import h5py
import numpy as np

def generate_synthetic_h5(out_path, n_samples=200, positive_rate=0.15, seed=42):
    """
    Generates a synthetic HDF5 dataset compatible with CachedSomaticDataset and train_production.py.
    Used for local training verification, smoke tests, and interface checks.
    """
    np.random.seed(seed)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    
    n_pos = int(n_samples * positive_rate)
    n_neg = n_samples - n_pos
    
    labels = np.array([1.0] * n_pos + [0.0] * n_neg, dtype=np.float32)
    np.random.shuffle(labels)
    
    # Pileups: (N, 5, 64, 21)
    # Channel 0: match (1), mismatch (0), no-coverage (-1)
    # Channel 1: base quality (0.0 to 1.0)
    # Channel 2: strand (0 or 1)
    # Channel 3: mapping quality (0.0 to 1.0)
    # Channel 4: candidate indicator (1 at center col 10, else 0)
    pileups = np.full((n_samples, 5, 64, 21), 1.0, dtype=np.float16)
    
    # For positives, introduce mismatches on a fraction of reads at center column
    vafs = np.zeros(n_samples, dtype=np.float32)
    for i in range(n_samples):
        if labels[i] == 1.0:
            # VAF between 0.02 and 0.50
            vaf = np.random.uniform(0.02, 0.45)
            vafs[i] = vaf
            n_alt_reads = max(1, int(64 * vaf))
            # Put mismatches (0.0) at column 10 for these reads
            pileups[i, 0, :n_alt_reads, 10] = 0.0
        else:
            # Negatives: small sequencing error noise (0 or 1 read)
            if np.random.rand() < 0.2:
                pileups[i, 0, 0, 10] = 0.0
                vafs[i] = 1.0 / 64.0
            else:
                vafs[i] = 0.0
                
        # Randomize qualities and strands
        pileups[i, 1] = np.random.uniform(0.5, 0.95, size=(64, 21)).astype(np.float16)
        pileups[i, 2] = np.random.choice([0.0, 1.0], size=(64, 21)).astype(np.float16)
        pileups[i, 3] = np.random.uniform(0.7, 1.0, size=(64, 21)).astype(np.float16)
        pileups[i, 4, :, :] = 0.0
        pileups[i, 4, :, 10] = 1.0 # center locus
        
    # Context tokens: 301 integer tokens in [0, 3] (A, C, G, T)
    context = np.random.randint(0, 4, size=(n_samples, 301), dtype=np.int8)
    
    # Chrom and pos
    chroms = [f"chr21" for _ in range(n_samples)]
    positions = np.sort(np.random.randint(15000000, 16000000, size=n_samples))
    
    with h5py.File(out_path, "w") as h5:
        h5.create_dataset("pileup", data=pileups, compression="gzip")
        h5.create_dataset("context", data=context, compression="gzip")
        h5.create_dataset("label", data=labels)
        h5.create_dataset("vaf", data=vafs)
        chrom_dt = h5py.string_dtype(encoding="utf-8")
        h5.create_dataset("chrom", data=chroms, dtype=chrom_dt)
        h5.create_dataset("pos", data=positions)
        h5.create_dataset("done", data=np.ones(n_samples, dtype=bool))
        
    print(f"Generated {n_samples} samples ({n_pos} pos, {n_neg} neg) -> {out_path}")

if __name__ == "__main__":
    generate_synthetic_h5("data/cache/demo_train.h5", n_samples=300, positive_rate=0.15, seed=1)
    generate_synthetic_h5("data/cache/demo_val.h5", n_samples=100, positive_rate=0.15, seed=2)
