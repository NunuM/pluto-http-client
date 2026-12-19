import {Entity, MediaType, PrimitiveMultiValueMap, StringEntity} from "../src";

describe("entities", () => {
    test("form-encodes reserved characters in object values", async () => {
        const entity = Entity.form({
            query: "a&b=c d+e",
            path: "/a/b?c=d",
            unicode: "olá"
        });

        const body = await entity.marshal();

        expect(Buffer.from(body as Uint8Array).toString("utf-8"))
            .toBe("query=a%26b%3Dc+d%2Be&path=%2Fa%2Fb%3Fc%3Dd&unicode=ol%C3%A1");
    });

    test("form-encodes repeated values from a PrimitiveMultiValueMap", async () => {
        const values = new PrimitiveMultiValueMap();
        values.add("tag", "a b");
        values.add("tag", "a&b");

        const entity = Entity.form(values);
        const body = await entity.marshal();

        expect(Buffer.from(body as Uint8Array).toString("utf-8"))
            .toBe("tag=a+b&tag=a%26b");
    });

    test("uses a concrete media type for StringEntity", async () => {
        const entity = new StringEntity("hello");

        expect(entity.mediaType.equals(MediaType.TEXT_PLAIN_TYPE)).toBe(true);
        expect(entity.mediaType.toString()).toBe("text/plain");
        expect(Buffer.from(await entity.marshal() as Uint8Array).toString("utf-8")).toBe("hello");
    });

    test("marshals JSON entities", async () => {
        const body = await Entity.json({hello: "world"}).marshal();

        expect(Buffer.from(body as Uint8Array).toString("utf-8")).toBe("{\"hello\":\"world\"}");
    });
});
