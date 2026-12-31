# columns

[![BloodPkg](https://bloodpkg.org/badge/dava96/columns.svg)](https://bloodpkg.org/pkg/dava96/columns/)

Columns gives developers field-level control over structure-of-arrays storage in Blood. By leveraging knowledge of their data and access patterns, developers can reduce memory consumption and accelerate specific queries whilst preserving ordinary Blood structs.

[View the visualisation](https://columns.bloodpkgs.org/)

Tested on **Blood 0.0.28**. The library uses only the standard library and requests no host capabilities.

## Install

Run inside your Blood application.

```sh
blood pkg add github:Dava96/columns@628ab1273dc81fbca963523af2c2eb59dc1a4c7d
blood check
```

Commit the updated `package.blood` and `package.lock`. Blood resolves the package from the repository root. Use `columns.` directly in your source.

## Worked example · A monthly sales report

A shop opens its January sales export in a desktop app. The file is already in memory. Each time the shop owner changes the country or date filter, the app counts matching orders. For example, **how many UK orders arrived in the first seven days of January?**

**The shop owner sees the same orders whichever layout you choose.** The app stores each order once. You can write a specialised filter that reads the compact columns directly, while the code that displays an order keeps using the original `Order` fields.

The app knows two things about the export that Blood can’t infer from an `Order`.

- **Countries repeat.** The shop ships to eight countries. Store each distinct name once and keep a one-byte ID on each order.
- **Every timestamp falls within one month.** Store the start of January once. Each order needs only the milliseconds elapsed since then.

Customer names can vary freely. Both `customer` and `cents` keep their default vectors.

```blood
struct Order {
    customer: str,
    country: str,
    placed_ms: u64,
    cents: u64,
}

@derive(columns.Layout)
struct MonthlyOrders {
    row: Order,
    country: CountryDictionary,
    placed_ms: MonthOffset,
}
```

The application defines [CountryDictionary](examples/sales/src/countries.blood) and [MonthOffset](examples/sales/src/month.blood) using `columns.Column`. The layout tells Columns where to use them. Code that creates and reads an order still uses the original country name and Unix timestamp.

```blood
let orders = MonthlyOrders.new(capacity: 3, placed_ms_month: january())
assert orders.push(Order { customer: "David", country: "United Kingdom", placed_ms: START, cents: 4200 })
assert orders.push(Order { customer: "Sarah", country: "United Kingdom", placed_ms: START + 1500, cents: 1850 })
assert orders.push(Order { customer: "James", country: "Australia", placed_ms: START + 3000, cents: 9400 })
assert count_before(orders, "United Kingdom", WEEK) == 2
```

### What the filter reads

The application supplies [`count_before`](examples/sales/src/main.blood). Columns generates the storage and accessors. It doesn’t automatically rewrite an existing filter. With both providers, the three rows are stored like this.

| Customer | Country ID | Milliseconds into January | Cents |
| --- | ---: | ---: | ---: |
| David | 0 | 0 | 4200 |
| Sarah | 0 | 1500 | 1850 |
| James | 1 | 3000 | 9400 |

#### Why a country takes one byte per order

The first time the app sees a country, it adds the name to a shared dictionary and assigns it a number. David and Sarah both ship to the UK, so both orders store the same ID. This is called **dictionary encoding**.

| Name in the dictionary | ID | Same ID in binary | Used by |
| --- | ---: | --- | --- |
| United Kingdom | 0 | `00000000` | David, Sarah |
| Australia | 1 | `00000001` | James |

The eight digits show the bits of **one byte**. A `u8` holds 256 possible IDs, enough for the shop’s eight destinations. Packing eight choices into three bits would take less space, but a byte lets the filter read each ID directly.

On the tested 64-bit Blood build, each `str` occupies a 24-byte slot in the country vector, even when the name repeats. That’s the size of the string value in the vector. The text “United Kingdom” itself is 14 UTF-8 bytes.

| Country vector | Per order | One million orders |
| --- | ---: | ---: |
| Original `str` values | 24 bytes | 24 MB |
| Dictionary IDs (`u8`) | 1 byte | 1 MB |

That saves **23 MB in the country vector**. The dictionary also needs space for the eight names and its lookup table. The benchmark below measures the whole process, including that cost.

#### Why a timestamp takes four bytes per order

**Sarah’s `1500` means 1.5 seconds into January.** Midnight on 1 January 2026 UTC is zero. Sarah placed her order at `00:00:01.500` that morning.

January is as long as a month gets. It contains 31 × 24 × 60 × 60 × 1,000 = **2,678,400,000 milliseconds**. The last millisecond has offset `2,678,399,999`, well below the `u32` maximum of `4,294,967,295`. So every month fits, and each timestamp takes **4 bytes instead of 8**.

For the first-week report, the filter looks up `United Kingdom` once, then scans only IDs and offsets. It counts ID `0` with an offset below `604800000` ms. The start of 8 January is excluded.

### What the shop owner sees

When the app displays Sarah’s order, `orders.get(1)` reconstructs an ordinary `Order`. The country provider turns ID `0` back into `United Kingdom`, and the time provider adds `1500` ms to the start of January. The display code needs no knowledge of either encoding.

```blood
assert orders.get(1) is .Some(o) && o.customer == "Sarah" && o.country == "United Kingdom" && o.placed_ms == START + 1500 && o.cents == 1850
```

The benchmark below measures counting matches. Displaying individual orders also costs time to reconstruct the rows you read.

Run the complete example from a checkout with `blood run --release sales.main`.

### Benchmark · One million orders

We built each layout from the same generated January orders, counted UK orders in the first week and replaced 10,000 scattered rows. Lower is better in every column.

| Layout | Build (ms) | Count (ms) | 10k edits (ms) | Peak build RSS (MiB) |
| --- | ---: | ---: | ---: | ---: |
| Blood std.SoA | 9.526 | 2.798 | 0.350 | 62.6 |
| Default vectors | 9.580 | 2.737 | 0.352 | 62.6 |
| Country IDs | 18.384 | 0.538 | 0.396 | 40.7 |
| Time offsets | 9.422 | 2.644 | 0.343 | 58.8 |
| Both providers | 26.453 | 0.381 | 0.392 | 36.9 |

With both providers, the count ran **7.3× faster** than Blood’s `std.SoA` and peak process memory during construction fell **41%**. The tradeoff was a **2.8× longer build** and **12% longer edits**. Country IDs alone delivered most of the improvement. For a single count, building the default vectors and scanning once took less time overall.

These are medians of three 25-sample runs on Blood 0.0.23, native `-O3` under WSL. Build includes generating rows and teardown. It excludes reading and parsing a CSV. Peak RSS covers the whole process. See the [benchmark method and memory by workload](examples/sales/README.md) and [raw results](examples/sales/results.csv).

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

The root package is the library. The [monthly sales report](examples/sales), [battle](examples/battle) and [shop](examples/quickstart) examples are workspace members with their own tests and benchmarks.

```sh
blood pkg lock
blood check
blood test --engine vm
blood show --expanded shop.Dashboard
```

With a native toolchain, run the guarded suite, example application and benchmarks.

```sh
blood test --release --guard
blood run --release sales.main
blood run --release battle.main
blood run --release shop.main
cd examples/quickstart
blood bench --samples 25 src/dashboard_bench.blood
blood bench --samples 25 src/bench.blood
```

## License

[MIT](LICENSE)
