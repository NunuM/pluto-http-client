import {Writable} from "stream";
import {ClientBuilder, StringEntity} from "../src";
import {createHttpServer, readBody, TestServer} from "./helpers";

describe("responses", () => {
    let server: TestServer;

    beforeEach(async () => {
        server = await createHttpServer((request, response) => {
            void readBody(request).then(() => {
                if (request.url === "/latin1") {
                    response.setHeader("content-type", "text/plain; charset=iso-8859-1");
                    response.end(Buffer.from("olá", "latin1"));
                    return;
                }

                response.setHeader("content-type", "text/plain");
                response.end("hello world");
            });
        });
    });

    afterEach(async () => {
        await server.close();
    });

    test("rejects a second readEntity call instead of hanging", async () => {
        const client = new ClientBuilder().build();
        const response = await client.target(server.url).request().get();

        expect(await response.readEntity(new StringEntity())).toBe("hello world");
        await expect(response.readEntity(new StringEntity()))
            .rejects.toThrow("Response body has already been consumed");
    });

    test("pipes the body to a writable and rejects later reads", async () => {
        const client = new ClientBuilder().build();
        const response = await client.target(server.url).request().get();
        const chunks: Buffer[] = [];
        const writable = new Writable({
            write(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null) => void) {
                chunks.push(chunk);
                callback();
            }
        });

        const finished = new Promise<void>((resolve, reject) => {
            writable.once("finish", resolve);
            writable.once("error", reject);
        });

        expect(response.readEntity(writable)).toBe(writable);
        await finished;

        expect(Buffer.concat(chunks).toString("utf-8")).toBe("hello world");
        expect(() => response.readEntity(writable)).toThrow("Response body has already been consumed");
        await expect(response.readEntity(new StringEntity()))
            .rejects.toThrow("Response body has already been consumed");
    });

    test("rejects reads after the response is closed", async () => {
        const client = new ClientBuilder().build();
        const response = await client.target(server.url).request().get();

        response.close();

        await expect(response.readEntity(new StringEntity())).rejects.toThrow();
    });

    test("decodes string entities using the response charset", async () => {
        const client = new ClientBuilder().build();
        const response = await client.target(server.url).path("/latin1").request().get();

        expect(response.getMediaType()?.getParameter("charset")).toBe("iso-8859-1");
        expect(await response.readEntity(new StringEntity())).toBe("olá");
    });

    test("rejects when an unmarshaller throws synchronously", async () => {
        const client = new ClientBuilder().build();
        const response = await client.target(server.url).request().get();
        const unmarshaller = {
            unmarshal(): Promise<string> {
                throw new Error("unmarshal failed");
            }
        };

        await expect(response.readEntity(unmarshaller)).rejects.toThrow("unmarshal failed");
    });
});
