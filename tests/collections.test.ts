import {
    Filter,
    FilterOrder,
    Header,
    List,
    MultiValueMap,
    NumberComparator,
    TreeMultiValueMap
} from "../src";

describe("collections", () => {
    const first = new Header("x-test", "first");
    const second = new Header("x-test", "second");
    const third = new Header("x-test", "third");

    test("supports standard Array methods on List", () => {
        const list = new List([first, second]);

        expect(list.map(header => header.value)).toEqual(["first", "second"]);
        expect(list.filter(header => header.value === "second").length).toBe(1);
        expect(list.slice(1).length).toBe(1);
    });

    test("keeps List entries unique and returns the new length from push", () => {
        const list = new List([first]);

        expect(list.push(first)).toBe(1);
        expect(list.push(second, second)).toBe(2);
        expect(Array.from(list)).toEqual([first, second]);
    });

    test("compares Lists of different sizes as unequal", () => {
        expect(new List([first]).equals(new List([first, second]))).toBe(false);
        expect(new List([first, second]).equals(new List([second, first]))).toBe(true);
    });

    test("replaces values when MultiValueMap.set is used", () => {
        const map = new MultiValueMap<Header>();

        map.add(first);
        map.add(second);
        expect(map.get("X-TEST")).toHaveLength(2);

        map.set(third);
        expect(map.get("x-test")).toHaveLength(1);
        expect(map.get("x-test")?.[0]).toBe(third);
    });

    test("appends duplicates when MultiValueMap.append is used", () => {
        const map = new MultiValueMap<Header>();

        map.append(first);
        map.append(second);
        map.append(first);

        expect(map.get("x-test")).toHaveLength(3);
        expect(Array.from(map.get("x-test") || []).map(header => header.value))
            .toEqual(["first", "second", "first"]);
    });

    test("orders numeric keys and supports range queries", () => {
        class Entry implements Filter {
            constructor(private readonly value: FilterOrder) {
            }

            equals(other: any): boolean {
                return other === this;
            }

            order(): FilterOrder {
                return this.value;
            }

            filter(): void {
            }

        }

        const map = new TreeMultiValueMap<number, Filter>(new NumberComparator());
        const high = new Entry(FilterOrder.PostRequest);
        const low = new Entry(FilterOrder.PreRequest);

        map.put(high.order(), high);
        map.put(low.order(), low);

        expect(map.size).toBe(2);

        const values: number[] = [];
        for (const filters of map.subMap(Number.MIN_SAFE_INTEGER, 0, true, false)) {
            for (const filter of filters) {
                values.push(filter.order());
            }
        }

        expect(values).toEqual([FilterOrder.PreRequest]);
    });
});
