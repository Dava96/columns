# Monthly sales report

[View the visualisation](https://dava96.github.io/columns/) · [Run the example](src/main.blood) · [Read the benchmark](src/bench.blood) · [Download results](results.csv)

The input represents a January 2026 sales export already parsed into orders. The report counts orders from the United Kingdom from 1 January up to, but excluding, 8 January UTC. The generated million-row sample has 28,234 matches.

## Storage constraints

[CountryDictionary](src/countries.blood) assigns IDs in insertion order. It supports 256 distinct labels between clears. Editing or removing a row preserves existing IDs, so removed labels still occupy dictionary slots until clear. Further unseen labels are refused when the dictionary fills. Choose wider IDs for larger sets. A nearly unique field can cost more space with a dictionary than a vector because the lookup table stores the labels too.

[MonthOffset](src/month.blood) takes the report bounds at construction. It rejects timestamps before the start, at or after the end, or beyond the range of a u32 offset. January spans 2,678,400,000 ms. The query compares elapsed milliseconds and assumes the rows belong to the report month.

The two providers leave name and amount unchanged. On the measured 64-bit build, a str slot is 24 bytes and u64 is 8 bytes. The four vectors therefore store 64 bytes per order by default, or 37 with both providers (24 + 1 + 4 + 8). These widths exclude string buffers, dictionary entries, shared bounds, allocator metadata and spare capacity.

## Measurements

Each cell is the median across three runs of 25 samples per benchmark on Blood 0.0.23, native `-O3` on x86-64 Linux under WSL. Times are milliseconds per operation or batch. RSS is peak resident memory in MiB for the entire benchmark process.

| Layout | Build | Count | 10k edits | Build RSS | Count RSS | Edit RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Blood std.SoA | 9.526 | 2.798 | 0.350 | 62.6 | 62.8 | 62.6 |
| Default vectors | 9.580 | 2.737 | 0.352 | 62.6 | 62.6 | 62.8 |
| Country IDs | 18.384 | 0.538 | 0.396 | 40.7 | 40.6 | 40.6 |
| Time offsets | 9.422 | 2.644 | 0.343 | 58.8 | 58.8 | 58.9 |
| Both providers | 26.453 | 0.381 | 0.392 | 36.9 | 36.9 | 36.9 |

- Build preallocates one million rows and includes deterministic generation, insertion and teardown. Stock consumes rows with push. Package layouts use push_owned. Input uses eight country literals and four customer literals. Real CSV parsing and allocations for unique customer names can change the results.
- Count and edits start with populated collections. Each count scans the full dataset. With IDs the query resolves the country once. With offsets it can skip the lower bound check because the provider validated it during insertion.
- Each edit batch replaces 10,000 complete orders at a stride of 7,919 modulo one million. Input changes between batches. Stock consumes replacements, while the package borrows them and checks provider constraints.
- The combined build varied from 19.27 to 26.52 ms and counts from 0.381 to 0.646 ms. The timing ratios describe these runs. Measure your own distribution and query mix.
- Tests compare all five layouts with a scalar count before and after edits on a smaller sample. [Boundary tests](src/tests.blood) cover the week and month cutoffs, dictionary capacity, rejected edits, swap removal and clearing.

## Reproduce

From the repository root, run these commands with a native toolchain. Repeat the last command three times for three rounds.

```sh
blood test --release --guard examples/sales
blood run --release sales.main
cd examples/sales
blood bench --samples 25 src/bench.blood
```

The CSV records per-run medians and p95 in nanoseconds, plus peak RSS in MiB.
