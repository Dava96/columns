# columns

Columns gives developers field-level control over structure-of-arrays storage in Blood. By leveraging knowledge of their data and access patterns, developers can reduce memory consumption and accelerate specific queries whilst preserving ordinary Blood structs.

Tested on **Blood 0.0.23**. The library uses only the standard library and requests no host capabilities.

## Install

Run inside your Blood application.

```sh
blood pkg add github:Dava96/columns@v0.1.0
blood check
```

Commit the updated `package.blood` and `package.lock`. Blood resolves the package from the repository root. Use `columns.` directly in your source.

## Worked example · Exam results in a spreadsheet

Suppose you’re building a spreadsheet that holds 100,000 exam results in memory. A teacher wants to know how many students would pass English if the pass mark rose from 60 to 70. Each time the teacher moves the slider, the spreadsheet counts marks at or above the new threshold.

Only the English column matters for this calculation. We’ll start with a compact representation using `Codec`, then use a custom `Column` to speed up repeated counts. Both layouts keep the same `Student` struct.

**[Try the interactive example ↗](https://dava96.github.io/columns/)** — Move the pass mark and switch between a default vector, a codec and a custom column to compare memory use and the work each count requires.

The spreadsheet uses `u64` for whole numbers. We know that English marks range from 0 to 100, so we can store each one in a single byte. The spreadsheet can keep reading and writing ordinary `Student` rows. Fields omitted from the layout keep their default vectors.

To try it, run `blood new grades`, enter the new folder, install columns and replace `main.blood` with this file.

```blood
namespace grades

@derive(Copy)
struct Student { id: u64, maths: u64, english: u64 }

@derive(Copy)
struct Grade {}

impl columns.Codec<u64,u8> for Grade {
    fn accepts(mark: u64) -> bool { mark <= 100 }
    fn encode(mark: u64) -> u8 { mark.to_u8() }
    fn decode(mark: u8) -> u64 { mark.to_u64() }
}

@derive(columns.Layout)
struct Results {
    row: Student,
    english: columns.Encoded<u8,Grade>,
}

fn passing(rows: Results.Rows, pass_mark: u8) -> u64 {
    let count = 0u64
    for mark in rows.view_of().english.values() {
        if mark >= pass_mark { count += 1 }
    }
    count
}

pub fn main() {
    let rows = Results.new(capacity: 100000)
    assert rows.push(Student { id: 1, maths: 80, english: 60 })
    assert rows.push(Student { id: 2, maths: 72, english: 85 })
    assert !rows.push(Student { id: 3, maths: 90, english: 101 })

    assert passing(rows, 60) == 2
    assert passing(rows, 70) == 1
    assert rows.get(0) is .Some(student) && student.english == 60
}

test "change the pass mark" { main() }
```

Run `blood test --engine vm` or `blood run` with a native toolchain. The example exits silently on success.

### What does Codec buy us?

The three methods on `Grade` define the valid range and the conversion in each direction. The package handles allocation, edits, removal and decoding. A mark of 101 is rejected even though it fits in a byte. The scan can read the stored bytes directly because this conversion preserves numerical order.

For 100,000 rows, English takes 100,000 bytes instead of 800,000. Across all three fields the payload falls from 2.4 MB to 1.7 MB, excluding spare capacity and metadata. If your row already uses `u8` and validation happens elsewhere, a plain vector is simpler and just as small.

### What if the slider moves frequently?

A [custom Column](examples/grades/src/distribution.blood) can keep a counter for each possible mark. To count passes at 70, it sums the 31 counters for 70 through 100. Editing a mark updates the old and new counters. This costs 808 extra bytes per sheet and avoids scanning every row on each slider movement.

The [runnable spreadsheet](examples/grades/src/main.blood) combines both providers on one row type.

```blood
@derive(columns.Layout)
struct Sheet {
    row: Student,
    maths: columns.Encoded<u8,Grade>,
    english: GradeDistribution,
}
```

With this layout, `sheet.view_of().english.passing(70)` returns the count. Finding the students' names or IDs still requires identifying the matching rows.

### When does it pay off?

The [benchmark](examples/grades/README.md) varies only English to isolate each choice. Times are **microseconds** for 100,000 rows on Blood 0.0.23 under WSL. The last two columns include 10,000 row replacements and either one count at the end or a count every 1,000 edits. Only the build column includes construction.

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

### How much memory does it use?

| Layout | Payload for 100,000 rows | Peak RSS during build |
| --- | ---: | ---: |
| `std.SoA` u64 | 2,400,000 bytes | 4.0 MiB |
| Default vectors | 2,400,000 bytes | 4.0 MiB |
| `std.SoA` u8 | 1,700,000 bytes | 3.3 MiB |
| `Codec` u64 → u8 | 1,700,000 bytes | 3.1 MiB |
| `Column` with histogram | 1,700,808 bytes | 3.2 MiB |

Compressing English saves **700,000 bytes (29.2% of the row data)**. The combined `Sheet` above also compresses maths, bringing its calculated payload to 1,000,808 bytes including counters. The benchmark keeps maths at u64 to isolate English.

Payload is calculated from 100,000 rows plus any counters. It excludes spare capacity, vector metadata and allocator overhead. Peak resident set size (RSS) measures the whole benchmark process, including the runtime. Each RSS value is the median of three runs reported to 0.1 MiB. Differences of a few tenths can vary between runs. See [memory by workload](examples/grades/README.md#memory-consumption) for reads and writes.

## Choose a storage strategy

| Need | Use | Example |
| --- | --- | --- |
| A vector for every field | `columns.SoA` on the row or a layout with only `row` | [Plain orders](examples/quickstart/src/main.blood) |
| Each value converts independently | `columns.Codec` with `columns.Encoded` | [Byte quantities](examples/quickstart/src/quantities.blood) |
| Storage needs shared state or a custom query | `columns.Column` | [Running count of fulfilled orders](examples/quickstart/src/fulfilment.blood) |

The example providers live in the application. Mix them on one layout without registering a deriver. A rejected push or set leaves the collection unchanged. Use `orders.rejected_field(order)` to identify a refused value. Swap removal changes row order.

- [API guide](docs/API.md) covers constructors, borrowed views, updates and diagnostics.
- [Provider tutorial](examples/quickstart/README.md) shows how to implement, test and benchmark custom storage.
- [Codec benchmarks](examples/quickstart/CODEC_BENCHMARKS.md) compare equivalent implementations on one million orders.

## Develop locally

The root package is the library. The [spreadsheet](examples/grades), [battle](examples/battle) and [shop](examples/quickstart) examples are workspace members with their own tests and benchmarks.

```sh
blood pkg lock
blood check
blood test --engine vm
blood show --expanded shop.Dashboard
```

With a native toolchain, run the guarded suite, example application and benchmarks.

```sh
blood test --release --guard
blood run --release grades.main
blood run --release battle.main
blood run --release shop.main
cd examples/quickstart
blood bench --samples 25 src/dashboard_bench.blood
blood bench --samples 25 src/bench.blood
```

## License

[MIT](LICENSE)
