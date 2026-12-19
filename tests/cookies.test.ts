import {ClientBuilder, Cookie, SameSite, StringEntity} from "../src";
import {createHttpServer, readBody, TestServer} from "./helpers";

describe("cookies", () => {
    test("parses values containing equals signs and all supported attributes", () => {
        const cookie = Cookie.fromString(
            "token=abc==; Path=/app; Domain=example.com; HttpOnly; Secure; SameSite=Lax; " +
            "Max-Age=0; Expires=Wed, 21 Oct 2015 07:28:00 GMT; Version=2; Comment=\"hello; world\""
        );

        expect(cookie).toBeDefined();
        expect(cookie?.name).toBe("token");
        expect(cookie?.value).toBe("abc==");
        expect(cookie?.path).toBe("/app");
        expect(cookie?.domain).toBe("example.com");
        expect(cookie?.httpOnly).toBe(true);
        expect(cookie?.secure).toBe(true);
        expect(cookie?.sameSite).toBe(SameSite.LAX);
        expect(cookie?.maxAge).toBe(0);
        expect(cookie?.version).toBe(2);
        expect(cookie?.comment).toBe("hello; world");
        expect(cookie?.expiry?.toISOString()).toBe("2015-10-21T07:28:00.000Z");
    });

    test("parses quoted values containing semicolons and equals signs", () => {
        const cookie = Cookie.fromString("sid=\"a;b=c\"; Path=/");

        expect(cookie?.value).toBe("a;b=c");
        expect(cookie?.path).toBe("/");
    });

    test("parses SameSite case-insensitively", () => {
        expect(Cookie.fromString("a=b; SameSite=strict")?.sameSite).toBe(SameSite.STRICT);
        expect(Cookie.fromString("a=b; SameSite=none")?.sameSite).toBe(SameSite.NONE);
    });

    test("serializes request cookies as name=value pairs only", () => {
        const cookie = new Cookie("session", "abc==");
        cookie.path = "/";
        cookie.httpOnly = true;
        cookie.maxAge = 3600;
        cookie.sameSite = SameSite.LAX;

        expect(cookie.toRequestString()).toBe("session=abc==");
    });

    test("serializes Set-Cookie attributes with valid names and date formats", () => {
        const cookie = new Cookie("sid", "abc==");
        cookie.path = "/";
        cookie.maxAge = 0;
        cookie.secure = true;
        cookie.httpOnly = true;
        cookie.expiry = new Date("2015-10-21T07:28:00.000Z");
        cookie.sameSite = SameSite.LAX;

        expect(cookie.toString()).toBe(
            "sid=abc==;Path=/;Max-Age=0;Secure;HttpOnly;Expires=Wed, 21 Oct 2015 07:28:00 GMT;SameSite=Lax"
        );
    });

    test("sends multiple cookies as one semicolon-delimited Cookie header", async () => {
        let cookieHeader: string | undefined;
        const server = await createHttpServer((request, response) => {
            void readBody(request).then(() => {
                cookieHeader = request.headers.cookie;
                response.end("ok");
            });
        });

        try {
            const client = new ClientBuilder().build();
            const response = await client
                .target(server.url)
                .request()
                .cookie(new Cookie("session", "abc=="))
                .cookie(new Cookie("theme", "dark"))
                .get();

            await response.readEntity(new StringEntity());

            expect(cookieHeader).toBe("session=abc==; theme=dark");
        } finally {
            await server.close();
        }
    });

    test("combines explicitly added Cookie headers with semicolons", async () => {
        let cookieHeader: string | undefined;
        const server = await createHttpServer((request, response) => {
            void readBody(request).then(() => {
                cookieHeader = request.headers.cookie;
                response.end("ok");
            });
        });

        try {
            const client = new ClientBuilder().build();
            const response = await client
                .target(server.url)
                .request()
                .addHeader("Cookie", "session=abc==")
                .addHeader("Cookie", "theme=dark")
                .get();

            await response.readEntity(new StringEntity());

            expect(cookieHeader).toBe("session=abc==; theme=dark");
        } finally {
            await server.close();
        }
    });

    test("reads response cookies from multiple Set-Cookie headers", async () => {
        const server = await createHttpServer((request, response) => {
            void readBody(request).then(() => {
                response.setHeader("Set-Cookie", [
                    "session=abc==; Path=/; HttpOnly; Secure; SameSite=Lax",
                    "theme=dark; Max-Age=3600; SameSite=Strict"
                ]);
                response.end("ok");
            });
        });

        try {
            const client = new ClientBuilder().build();
            const response = await client.target(server.url).request().get();
            await response.readEntity(new StringEntity());

            const session = response.getCookies().get("session")?.[0];
            const theme = response.getCookies().get("theme")?.[0];

            expect(session?.value).toBe("abc==");
            expect(session?.path).toBe("/");
            expect(session?.httpOnly).toBe(true);
            expect(session?.secure).toBe(true);
            expect(session?.sameSite).toBe(SameSite.LAX);

            expect(theme?.value).toBe("dark");
            expect(theme?.maxAge).toBe(3600);
            expect(theme?.sameSite).toBe(SameSite.STRICT);
        } finally {
            await server.close();
        }
    });
});
