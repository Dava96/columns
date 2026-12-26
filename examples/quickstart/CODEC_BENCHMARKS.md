# Codec versus a hand-written Column

This example depends only on columns. [Quantity](src/quantities.blood) implements Codec for u64 values stored as u8. [Direct](src/bench.blood) implements Column and WithCapacity for the same rule. Both layouts keep cents in a u64 vector, accept quantities from 0 through 255 and reject larger quantities.

## Results

Blood 0.0.23, native -O3 on Linux x86-64 under WSL. Each entry is the median of five run medians with 25 samples per run. Times are milliseconds per million rows. A positive difference means Codec took longer.

| Workload | Codec ms | Direct ms | Difference | Codec RSS (MiB) | Direct RSS (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Construct with capacity | 1.0818 | 1.0777 | +0.39% | 10.2 | 10.2 |
| Construct from zero capacity | 1.1590 | 1.1523 | +0.59% | 13.3 | 13.9 |
| Sequential get | 0.5115 | 0.5069 | +0.90% | 10.1 | 10.1 |
| Scattered get | 4.9390 | 4.9423 | -0.07% | 10.2 | 10.2 |
| Scan encoded bytes | 0.0469 | 0.0470 | -0.22% | 10.1 | 10.2 |
| Sequential set | 1.2522 | 1.2517 | +0.04% | 10.2 | 10.2 |
| Scattered set | 4.9580 | 4.9593 | -0.03% | 10.2 | 10.2 |

Both layouts store one byte of quantity and eight bytes of cents per row, or 9,000,000 bytes of payload per million orders. The RSS columns show median peak resident memory for the whole process across five runs, including the runtime and allocator. Starting from zero capacity raised the median peak from 10.2 MiB to 13.3 MiB for Codec and 13.9 MiB for Direct. The [individual runs](results.csv) overlap substantially.

Across these workloads the median differences were below 1%. Run-to-run variation exceeded those differences. Sequential get ranged from 2.84% faster to 5.96% slower with Codec. The zero-capacity case was especially noisy. All runs, including the noisier last one, are in [results.csv](results.csv) with per-run p95 and peak process memory. These results do not establish zero overhead for other types, codecs, machines or build modes.

## What costs time

- Construction includes allocation, input generation, validated pushes and teardown. Providing a capacity of one million reduced the Codec construction median by about 7% here. Use a hint when the size is predictable.
- Reads and writes start with a populated collection. Get sums both decoded quantity and cents. Set replaces both fields with changing input. The scattered cases use a fixed stride of 7,919 modulo one million, visiting every index once, including the cost of calculating indices. These are permutations, not random draws.
- The raw scan is a control. Both implementations expose a borrowed u8 slice to the same sum function. This reads only quantities and skips decoding. Comparing that with get does not isolate decoding cost.
- Set validates every update. A changing salt and a read after each batch keep the workload observable. The correctness test compares both paths to expected values for a smaller input before and after edits.
- Neither path times the optional codec audit or rejected_field lookup. Construction here measures runtime collection creation, not compilation.

## Reproduce

Run from this directory with a native Blood toolchain. Repeat the last command five times for the same sample count.

```sh
blood test --release --guard -k "benchmark paths"
blood bench --samples 25 src/bench.blood
```

See [failure examples](src/diagnostics.blood) and [interpreting diagnostics](../../docs/API.md#diagnose-bad-data-and-codecs).
