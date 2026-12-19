import http, {IncomingMessage, ServerResponse} from "http";
import http2 from "http2";
import {AddressInfo} from "net";
import {Readable} from "stream";

export interface TestServer {
    url: string;
    close(): Promise<void>;
}

interface ConnectionServer {
    closeAllConnections?: () => void;
}

export function readBody(stream: Readable): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];

        stream.on("data", (chunk: Buffer | string) => {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        stream.once("end", () => resolve(Buffer.concat(chunks)));
        stream.once("error", reject);
    });
}

export async function createHttpServer(
    handler: (request: IncomingMessage, response: ServerResponse) => void
): Promise<TestServer> {
    const server = http.createServer(handler);

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

    const {port} = server.address() as AddressInfo;

    return {
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((resolve) => {
            server.close(() => resolve());
            (server as http.Server & ConnectionServer).closeAllConnections?.();
        })
    };
}

export async function createHttp2Server(
    handler: (request: http2.Http2ServerRequest, response: http2.Http2ServerResponse) => void
): Promise<TestServer> {
    const server = http2.createServer(handler);

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

    const {port} = server.address() as AddressInfo;

    return {
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((resolve) => {
            server.close(() => resolve());
            (server as http2.Http2Server & ConnectionServer).closeAllConnections?.();
        })
    };
}
