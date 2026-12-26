# Counting injured units

A player changes the warning threshold while a strategy game is running. How many units have more than zero HP and less than the selected threshold? An exact match is excluded. The test uses the same health values and the same two position fields in every layout.

[Start with the runnable example](src/main.blood) · [Read the histogram implementation](src/histogram.blood) · [Inspect the benchmark](src/bench.blood) · [Run results](results.csv)

## What changes

| Layout | Logical HP | Stored HP | Count below a threshold |
| --- | --- | --- | --- |
| Blood `std.SoA` | u64 | u64 | Scan all values |
| Default `columns.Layout` | u64 | u64 | Same scan |
| Blood `std.SoA` with a byte field | u8 | u8 | Scan all bytes |
| `columns.Codec` | u64 | u8 | Same byte scan |
| Custom `columns.Column` | u64 | u8 and a histogram | Sum the counts from 1 up to the threshold, exclusive |

The Codec and custom Column both enforce the 100 HP limit. The ordinary vectors accept any value of their field type. All timed inputs are valid. The stock layouts use Blood's own consuming push and set. The package layouts use borrowed push and set and preflight provider values. Timings include these differences.

A byte vector alone gives the same health payload as the codec if the application can use u8 throughout. With a codec the application keeps u64 while using one byte per stored value. The histogram adds 101 u64 counters (808 bytes for the whole collection). That extra state buys a different query algorithm. It helps counts over a small, bounded domain. Listing the matching units or drawing them on a map still requires identifying individual rows.

## Workload

- **Build** preallocates space for 100,000 rows and includes deterministic input generation, insertion and teardown.
- **Query** counts injured units in a prebuilt collection. The threshold alternates between 25 and 50. All four scans read only health. Both u64 layouts share a scan function and both u8 layouts share another.
- **Writes** replace 10,000 whole rows, including both coordinates. The stride is 7,919 modulo 100,000. Values change across batches. All layouts use the same order and data.
- **Mixed** uses the same 10,000 writes, querying after the last write or every 1,000 writes. Queries contribute to the checksum. Construction is outside the timed loop.
- **Correctness** compares counts at every threshold from 0 to 101 with a reference on a smaller population. It checks query totals and updated health values across several write schedules. A separate test covers invalid health, moving the tail, clearing and reuse.

## Measurements

Times in microseconds per operation or batch. Lower is faster. Each cell is the median of three run medians with 25 samples per run, using Blood 0.0.23 at `-O3` on x86-64 Linux under WSL.

| Layout | Build | Count | 10k writes | Writes + 1 count | Writes + 10 counts |
| --- | ---: | ---: | ---: | ---: | ---: |
| `std.SoA` u64 | 239.48 | 11.35 | 39.75 | 51.61 | 156.26 |
| `columns.Layout` default vectors | 234.43 | 11.29 | 52.63 | 64.99 | 167.37 |
| `std.SoA` u8 | 246.25 | 15.56 | 39.22 | 54.56 | 193.41 |
| `Codec` u64 → u8 | 243.09 | 15.57 | 53.94 | 69.04 | 208.57 |
| `Column` with histogram | 313.15 | 0.013 | 84.53 | 84.56 | 85.28 |

The default vectors scanned about as fast as Blood's u64 layout. The codec matched the byte scan but took longer to update than either stock layout. The histogram cost about 31% more to build than stock u64 and more than doubled the cost of writes alone. With ten counts per batch it cut elapsed time by 45%. These mixed timings assume the collection already exists. Include the build time if you discard it after one batch.

## Memory consumption

Payload is calculated from 100,000 rows plus any counters. It excludes spare capacity, vector metadata and allocator overhead. Peak resident set size (RSS) measures the whole benchmark process, including the runtime. Each RSS value is the median of three runs reported to 0.1 MiB. Differences of a few tenths can vary between runs.

| Layout | Payload (bytes) | Build (MiB) | Count (MiB) | Writes (MiB) | + 1 count (MiB) | + 10 counts (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `std.SoA` u64 | 1,600,000 | 3.2 | 3.2 | 3.2 | 3.2 | 3.1 |
| Default vectors | 1,600,000 | 3.2 | 3.2 | 3.2 | 3.1 | 3.1 |
| `std.SoA` u8 | 900,000 | 2.4 | 2.4 | 2.4 | 2.4 | 2.4 |
| `Codec` u64 → u8 | 900,000 | 2.4 | 2.4 | 2.4 | 2.3 | 2.4 |
| `Column` with histogram | 900,808 | 2.5 | 2.4 | 2.3 | 2.4 | 2.3 |

The two f32 coordinates take 8 bytes per row. Storing health in one byte saves 43.8% across all fields. The histogram adds 101 × 8 = 808 bytes per collection, below the resolution of the RSS measurements.

## Reproduce

From the repository root with a native toolchain, run the following commands. Repeat the last command three times to collect three rounds.

```sh
blood test --release --guard
blood run --release battle.main
cd examples/battle
blood bench --samples 25 src/bench.blood
```

The [CSV](results.csv) records nanoseconds and process peak RSS. Process memory includes the benchmark runtime. The health payload sizes in the example come from the element widths.
