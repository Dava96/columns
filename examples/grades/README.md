# Exam results in a spreadsheet

Change the English pass mark from 60 to 70 and count students at or above it. A zero passes at zero, and 100 passes at 100.

- [Run the example](src/main.blood) to compare scanning compact marks with querying a distribution. Both accept the same Student rows.
- [Read the custom Column](src/distribution.blood) to see how to maintain 101 counters through edits, swap removal and clearing.
- [Inspect the benchmark](src/bench.blood) or download the [three runs](results.csv).

## Comparing layouts

The runnable Sheet combines compact maths marks with an English distribution. For the benchmark we keep ID and maths as ordinary u64 vectors in every layout. Only English changes. Each layout receives identical valid data. Blood's stock layouts use consuming push and set. Package layouts use borrowed operations with provider checks. Only the codec and distribution enforce the 0–100 range.

Times in microseconds per batch, lower is faster. Each cell is the median of three run medians with 25 samples each, using Blood 0.0.23 at `-O3` on Linux x86-64 under WSL.

| Layout | Build | Count | 10k writes | Writes + 1 count | Writes + 10 counts |
| --- | ---: | ---: | ---: | ---: | ---: |
| `std.SoA` u64 | 274.19 | 9.76 | 44.72 | 55.98 | 145.85 |
| `columns.Layout` default vectors | 277.25 | 9.75 | 62.86 | 72.69 | 161.60 |
| `std.SoA` u8 | 282.51 | 10.95 | 45.84 | 56.11 | 155.30 |
| `Codec` u64 → u8 | 277.42 | 10.93 | 61.27 | 71.80 | 169.42 |
| `Column` with histogram | 355.83 | 0.017 | 94.06 | 93.57 | 92.41 |

- **Default vectors** matched the stock u64 scan closely. Replacing rows took about 41% longer.
- **Codec** matched the stock byte scan closely. It saved space compared with u64, but counting took about 12% longer.
- **GradeDistribution** took 67% longer than stock u64 for edits plus one count and 37% less time for edits plus ten counts. Building it cost an extra 82 µs, enough to outweigh the saving if you discard the sheet after just one such batch.

The histogram answers a different question from a row lookup. It counts passing students without identifying them. If marks never change and counts are all you need, building a histogram once on import may suffice.

## Memory consumption

Payload is calculated from 100,000 rows plus any counters. It excludes spare capacity, vector metadata and allocator overhead. Peak resident set size (RSS) measures the whole benchmark process, including the runtime. Each RSS value is the median of three runs reported to 0.1 MiB. Differences of a few tenths can vary between runs.

| Layout | Payload (bytes) | Build (MiB) | Count (MiB) | Writes (MiB) | + 1 count (MiB) | + 10 counts (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `std.SoA` u64 | 2,400,000 | 4.0 | 4.0 | 4.0 | 3.9 | 4.0 |
| Default vectors | 2,400,000 | 4.0 | 3.9 | 3.8 | 3.9 | 4.0 |
| `std.SoA` u8 | 1,700,000 | 3.3 | 3.2 | 3.1 | 3.1 | 3.1 |
| `Codec` u64 → u8 | 1,700,000 | 3.1 | 3.2 | 3.1 | 3.2 | 3.2 |
| `Column` with histogram | 1,700,808 | 3.2 | 3.1 | 3.1 | 3.1 | 3.2 |

ID and maths take 16 bytes per row. Storing English in one byte saves 29.2% across the three fields. The histogram adds 101 × 8 = 808 bytes per collection, below the resolution of the RSS measurements.

## Method

- Build includes reserving capacity, generating 100,000 rows, inserting them and teardown. Other timings exclude setup.
- Count alternates between pass marks of 60 and 70. Both u64 scans share one function and both byte scans share another. The histogram sums counters from the pass mark through 100 inclusive.
- Each edit batch replaces 10,000 whole rows, stepping by 7,919 modulo 100,000 with changing values across batches. Mixed batches count once after all edits or every 1,000 edits. Small timing differences between histogram batches are within run-to-run variation.
- Tests compare each layout with a reference count for every threshold from 0 through 101 on 257 rows. They also check updated marks and batch checksums across four query schedules. Separate tests cover invalid edits, removal and reuse.

## Reproduce

From the repository root run the following with a native toolchain. Repeat the last command three times for three rounds.

```sh
blood test --release --guard
blood run --release grades.main
cd examples/grades
blood bench --samples 25 src/bench.blood
```

The CSV uses nanoseconds for timings. Peak RSS includes runtime memory. The payload sizes in the [main README](../../README.md) use field widths.
