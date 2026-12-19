import {EntityTag, Header, HttpHeaders, MediaType} from "../src";

describe("headers", () => {

    test("serializes entity tags", () => {
        const h = new EntityTag("test");
        expect(h.value).toBe("\"test\"");
        expect(h.key).toBe(HttpHeaders.ETAG);

        const h1 = new EntityTag("test", true);
        expect(h1.value).toBe("W/\"test\"");

        expect(EntityTag.fromString("\"test\"").value).toBe("\"test\"");
        expect(EntityTag.fromString("\"test\"").isWeak).toBe(false);

        expect(EntityTag.fromString("W/\"test\"").value).toBe("W/\"test\"");
        expect(EntityTag.fromString("W/\"test\"").rawValue()).toBe("test");
        expect(EntityTag.fromString("W/\"test\"").isWeak).toBe(true);
    });

    test("compares headers by name and value", () => {
        expect(new Header(HttpHeaders.VARY, "encoding").equals(new Header(HttpHeaders.VARY, "encoding")))
            .toBe(true);
        expect(new Header(HttpHeaders.VARY, "encoding").equals(new Header(HttpHeaders.VARY, "range")))
            .toBe(false);
        expect(new Header(HttpHeaders.VARY, "encoding").equals(null))
            .toBe(false);
    });

    test("clones headers", () => {
        const h = new Header(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_TYPE.toString());
        const h1 = h.clone();

        expect(h == h1).toBe(false);
        expect(h.id() === h1.id()).toBe(true);
        expect(h.equals(h1)).toBe(true);
    });

    test("lowercases header identifiers", () => {
        const h = new Header(HttpHeaders.ACCEPT, MediaType.TEXT_XML_TYPE.toString());

        expect(h.id() === "accept").toBe(true);
        expect(h.key === HttpHeaders.ACCEPT).toBe(true);
    });

    test("rejects invalid header names and values", () => {
        expect(() => new Header("bad header", "value")).toThrow();
        expect(() => new Header("x-test", "value\r\nInjected: yes")).toThrow();
    });
});
