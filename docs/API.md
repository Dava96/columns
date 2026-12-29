# columns

Choose the physical storage for each field and work with owned logical rows. This Blood v0.0.23 library uses only the standard library and requests no host capabilities.

[Installation and quick start](../README.md) · [Provider tutorial](../examples/quickstart/README.md)

## Use an existing row

The [quick start](../examples/quickstart/src/main.blood) has [one dependency](../examples/quickstart/package.blood), `columns`.

```blood
namespace shop

@derive(Copy)
struct Order { quantity: u64, fulfilled: bool, cents: u64 }

@derive(columns.Layout)
struct Orders { row: Order }

pub fn main() {
    let orders = Orders.new(capacity: 1000)
    let order = Order { quantity: 4, fulfilled: false, cents: 250 }
    assert orders.push(order)
    assert orders.view_of().quantity[0] == 4
    assert orders.get(0) is .Some(saved) && saved.quantity * saved.cents == 1000
}
```

The layout names the row type first. Every field uses a vector unless you explicitly supply a provider. Use `Orders.new(.{})` to omit the capacity hint. The generated type is `Orders.Rows`. Functions working on one order take an ordinary `Order`.

If you own the row and only need vectors, you can instead put `@derive(columns.SoA)` directly on Order and call `Order.rows(capacity: 1000)`.

## Inspect generated code

```sh
blood show --docs columns.Layout
blood show --expanded shop.Orders
blood show --docs columns.Column
```

The view returned by `orders.view_of()` borrows the collection. Vector fields expose read-only slices. Finish using the view before making edits.

## Row operations

| Call | Contract |
| --- | --- |
| `rows.len()` | Number of rows |
| `rows.rejected_field(order)` | First field refusing the value, or None. Checks values only. |
| `rows.push(order)` | Append if every field accepts its value |
| `rows.push_owned(move order)` | Consume the row and transfer vector fields directly, even though validation can still reject the append |
| `rows.set(i, order)` | Replace an existing row after validating every field |
| `rows.get(i)` | Owned `Option<Order>`, independent of future edits |
| `rows.swap_remove(i)` | Move the last row into the gap, changing order |
| `rows.clear()` | Reset every column |

Push, set and swap removal return false on rejection or an invalid index, leaving the collection unchanged. Check return values in application code.

## Choosing a write path

Use `push_owned(move row)` when you can give up ownership even on rejection. All acceptance checks run before the first mutation. Ordinary vector fields move into place on success. Provider fields still use the provider's add operation. Use `push(row)` when you want to retain the input or retry it.

## Choose Codec or Column

Use **Codec** when you can convert each value in isolation. Use **Column** when storage needs context from other rows, a custom layout or a running aggregate. Without either requirement, keep the default vector.

The [worked example](../examples/quickstart/README.md) combines a quantity codec and a running count in one layout. It includes [seeded tests against a vector](../examples/quickstart/src/model_tests.blood) and [paired benchmarks](../examples/quickstart/src/dashboard_bench.blood) using only columns and Blood's standard library.

## Store one encoded value per row

If each logical value maps independently to one stored value, implement [Codec<T,S>](../src/encoded.blood) in your application. T is the logical type and S is the element type of the backing vector and must implement `std.Storable`. The [runnable example](../examples/quickstart/src/quantities.blood) uses only this package and the standard library.

```blood
namespace quantities

// Only the application decides which quantities are valid.
@derive(Copy)
struct Quantity {}

impl columns.Codec<u64,u8> for Quantity {
    fn accepts(x: u64) -> bool { x <= 255 }
    fn encode(x: u64) -> u8 { x.to_u8() }
    fn decode(x: u8) -> u64 { x.to_u64() }
}

@derive(Copy)
struct Order { quantity: u64, cents: u64 }

@derive(columns.Layout)
struct Orders {
    row: Order,
    quantity: columns.Encoded<u8,Quantity>,
}

let orders = Orders.new(capacity: 8)
assert orders.push(.{ quantity: 255, cents: 5 })
assert !orders.push(.{ quantity: 256, cents: 6 })
let bytes = orders.view_of().quantity.values()
assert bytes[0] == 255u8
```

The application defines Quantity. The package supplies `columns.Encoded<S,C>`, where C is the codec type. It handles allocation, indexing, swap removal and reset. The layout infers the logical type from Order. Validation runs before mutation. For every accepted value, decoding its encoding must recover the original value. The `values()` slice borrows the stored data.

Use the full Column trait when encoding needs shared state or a different storage layout.

## Diagnose bad data and codecs

For a failed borrowed push, ask the same collection which field rejected the row. This method is generated on Layout, SoA and Schema collections. It checks the current provider state in row declaration order and stops at the first refusal. It never modifies the collection.

```blood
let orders = Orders.new(.{})
let row = Order { quantity: 256, cents: 5 }
assert !orders.push(row)
assert orders.rejected_field(row) is .Some(field) && field == "quantity"
```

For set, check the index too. If the index is outside the collection, set returns false even for an acceptable row. For push_owned, check first if you need the original value for an error message. Checking every successful push twice adds validation work. Keep the diagnostic on the failure path when borrowing.

### Check a codec in a Blood test

```blood
test "quantity boundaries" {
    columns.assert_codec<u64,u8,Quantity>([0,1,127,128,255],[256,std.u64.MAX])
}
```

The first list must have at least one accepted input. The second list contains values the codec must reject. The helper checks admission and round trips for accepted inputs. It reports the zero-based index within the relevant list. A codec that drops the high bit reports a changed value at index 3 for the inputs above. A trap inside user code remains a trap. Include values near boundaries, or enumerate a small domain such as all 256 byte values.

For a structured failure, call `columns.check_codec` and catch `columns.CodecError { index, reason }`. Passing the codec type directly also gives the compiler a specific trait bound to check. On Blood 0.0.23, a missing implementation in a layout alone can produce `unbound_impl_param`. Check that the logical type, stored type and codec in the test match the layout.

### Check whether the encoding saves space

```blood
test "quantity storage budget" {
    let size = columns.check_codec<u64,u8,Quantity>([0,255],[256])?
    assert size.logical_bytes == 8 && size.stored_bytes == 1
    if size.advice() is .Some(message) { std.r#test.fail_msg(message) }
}
```

Only turn the advice into a test failure if reducing inline size is a requirement. The estimate compares element sizes. It excludes heap payloads, spare capacity and conversion time. Equal-width encodings may still help validation or search. The library does not run probes or log warnings during normal collection use.

[Runnable checks](../examples/quickstart/src/diagnostics.blood) cover lossy conversions, incorrect admission, missing valid samples and equal-width encodings. [Benchmark results](../examples/quickstart/CODEC_BENCHMARKS.md) compare the same conversion with a direct Column implementation.

## Author a provider

`columns` supplies the [Column<T> trait](../src/columns.blood). All specialised implementations are supplied by the caller. To override a field, add a field with the same name to the layout and give it the type of your provider.

```blood
pub trait Column<T> {
    fn size(c: Self) -> u64
    fn accepts(c: Self, x: T) -> bool
    fn add(mut c: Self, x: T)
    fn write(mut c: Self, i: u64, x: T)
    fn read(c: Self, i: u64) -> T
    fn erase(mut c: Self, i: u64)
    fn reset(mut c: Self)
}
```

Start empty. Check admissibility before mutation. Add appends one value, write replaces one and read returns an owned value. Erase moves the last value into the gap. Reset empties the provider for reuse.

| Construction | How to opt in |
| --- | --- |
| Explicit instance | Pass a fresh instance as `<field>_storage` |
| Shared capacity | Implement `columns.WithCapacity` and mark the provider with `@columns.SoA(with_capacity)` |
| Configuration and shared capacity | Implement `columns.Configured<A>` and mark the provider with `@columns.SoA(config: "setting")`, where setting is a field of type A on the provider |

The generated constructor takes a required `<field>_<setting>` argument for each configured field. Capacity defaults to zero.

## Other declarations

[Declaration tests](../examples/quickstart/src/api_tests.blood) demonstrate the less common forms.

- `@derive(columns.SoA)` on an ordinary struct generates vector storage. A defaulted `priv quantity_storage: columns.Using<MyProvider> = .{}` marker selects a provider for quantity. Other derives can see this empty field. Layout ignores the markers and uses its own choices.
- `@derive(columns.Schema)` uses `columns.Stored<T,C>` fields to generate a separate logical type named `Order.Row` and an `Order.rows(...)` constructor. The declaration itself is a schema. Use public required fields without refinement annotations.
- `@derive(columns.Table)` is the lower-level form. Each field must be a `columns.Slot<T,C>` created from an empty provider with `columns.slot`. It generates a companion Row and basic operations. For named constructors and borrowed views use Layout.

## Constraints

Use nonempty, concrete, non-linear structs. Explicit field alignment is refused. Vector fields must support Clone because push and set borrow the row and get reconstructs an owner. This requirement also applies if the caller only uses push_owned. Large owned values can be expensive to copy. Generated backing fields are private to the declaring namespace. Mutating those fields directly inside that namespace can violate alignment. A provider that traps or violates its contract cannot be rolled back.

Use one of `std.SoA` or `columns.SoA` on a given type. Blood v0.0.23 gives both derives the same internal implementation name. Use columns.Layout on separate descriptors to combine stock and custom collections for the same application type.
