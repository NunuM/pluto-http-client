import {Cookie, SameSite} from "../core/cookie";

export enum Event {
    Token, QuotedString, Comment, Separator, Control
}

export class HttpHeaderReader {

    private index: number;
    private readonly length: number;
    private _value?: string;
    private event?: Event;

    private static readonly TOKEN = 0;
    private static readonly QUOTED_STRING = 1;
    private static readonly COMMENT = 2;
    private static readonly SEPARATOR = 3;
    private static readonly CONTROL = 4;

    private static readonly WHITE_SPACE = new Set(['\t', '\r', '\n', ' ']);

    private static readonly SEPARATORS = new Set(
        ['(', ')', '<', '>', '@', ',', ';', ':', '\\', '"', '/', '[', ']', '?', '=', '{', '}', ' ', '\t']
    );

    private static readonly TYPE_TABLE = HttpHeaderReader.createTableType();
    private static readonly IS_TOKEN = HttpHeaderReader.createTokenTable();


    constructor(private header: string, private processComments = false) {
        this.index = 0;
        this.length = header.length
    }


    hasNext(): boolean {
        return this.skipWhiteSpace();
    }


    get value(): string | undefined {
        return this._value;
    }

    skipWhiteSpace(): boolean {
        for (; this.index < this.length; this.index++) {
            if (!this.isWhiteSpace(this.header.charAt(this.index))) {
                return true;
            }
        }

        return false;
    }


    isWhiteSpace(c: string): boolean {
        return HttpHeaderReader.WHITE_SPACE.has(c);
    }

    isSeparator(c: string): boolean {
        return HttpHeaderReader.SEPARATORS.has(c);
    }


    nextToken(): string {
        const e = this.next(false);
        if (e != Event.Token) {
            throw new Error("Next event is not a Token:" + this.index);
        }

        return this._value || "";
    }


    nextSeparator(seperator: string) {
        const e = this.next(false);
        if (e != Event.Separator) {
            throw new Error("Next event is not a Separator" + this.index);
        }

        if (seperator != this._value?.charAt(0)) {
            throw new Error(`Expected separator '${seperator}' instead of ${this._value?.charAt(0)} at index ${this.index}`);
        }
    }

    hasNextSeparator(separator: string, skipWhiteSpace: boolean) {
        if (skipWhiteSpace) {
            this.skipWhiteSpace();
        }

        if (this.index >= this.length) {
            return false;
        }

        let c = this.header.charAt(this.index);
        return this.isSeparator(c) && c == separator;
    }


    next(skipWhiteSpace: boolean = true, preserveBackslash = false): Event {

        this.event = this.process(this.getNextCharacter(skipWhiteSpace), preserveBackslash);

        return this.event;
    }

    getNextCharacter(skipWhiteSpace: boolean): number {
        if (skipWhiteSpace) {
            this.skipWhiteSpace();
        }

        if (this.index >= this.length) {
            throw new Error("HTTP_HEADER_END_OF_HEADER:" + this.index);
        }

        return this.header.charCodeAt(this.index);
    }

    getType(c: number): number {
        return HttpHeaderReader.TYPE_TABLE[c];
    }

    isToken(c: number): boolean {
        return HttpHeaderReader.IS_TOKEN[c];
    }

    processQuotedString(preserveBackslash: boolean) {
        let filter = false;

        for (let start = ++this.index; this.index < this.length; this.index++) {
            const c = this.header.charCodeAt(this.index);
            if (!preserveBackslash && c == '\\'.charCodeAt(0)) {
                this.index++;
                filter = true;
            } else if (c == '\r'.charCodeAt(0)) {
                filter = true;
            } else if (c == '"'.charCodeAt(0)) {
                this._value = (filter) ? this.filterToken(this.header, start, this.index, preserveBackslash) : this.header.substring(start, this.index);

                this.index++;
                return;
            }
        }

        throw Error("HTTP_HEADER_UNBALANCED_QUOTED" + this.index);
    }

    nextQuotedString(): string | undefined {
        const e = this.next(false);
        if (e != Event.QuotedString) {
            throw new Error(`Next event is not a Quoted String. Index: ${this.index}`);
        } else {
            return this._value;
        }
    }

    nextTokenOrQuotedString(preserveBackslash: boolean): string {
        const e = this.next(false, preserveBackslash);
        if (e != Event.Token && e != Event.QuotedString) {
            throw new Error("Next event is not a Token or a Quoted String, " + this._value + this.index);
        } else {
            return this._value || "";
        }
    }


    filterToken(s: string, start: number, end: number, preserveBackslash: boolean = false): string {
        const buffer: string[] = [];
        let c;
        let gotEscape = false;
        let gotCR = false;

        for (let i = start; i < end; i++) {
            c = s.charAt(i);
            if (c == '\n' && gotCR) {
                gotCR = false;
                continue;
            }

            gotCR = false;
            if (!gotEscape) {
                if (!preserveBackslash && c == '\\') {
                    gotEscape = true;
                } else if (c == '\r') {
                    gotCR = true;
                } else {
                    buffer.push(c);
                }
            } else {
                buffer.push(c);
                gotEscape = false;
            }
        }

        return buffer.join("");
    }

    processComment(): void {
        let filter = false;
        let nesting;
        let start;

        for (start = ++this.index, nesting = 1; nesting > 0 && this.index < this.length; this.index++) {
            let c = this.header.charAt(this.index);
            if (c == '\\') {
                this.index++;
                filter = true;
            } else if (c == '\r') {
                filter = true;
            } else if (c == '(') {
                nesting++;
            } else if (c == ')') {
                nesting--;
            }
        }
        if (nesting != 0) {
            throw new Error("HTTP_HEADER_UNBALANCED_COMMENTS" + this.index);
        }

        this._value = (filter) ? this.filterToken(this.header, start, this.index - 1) : this.header.substring(start, this.index - 1);
    }


    process(c: number, preserveBackslash: boolean) {

        if (c > 127) {
            this.index++;
            return Event.Control;
        }

        switch (this.getType(c)) {
            case HttpHeaderReader.TOKEN: {
                const start = this.index;
                for (this.index++; this.index < this.length; this.index++) {
                    if (!this.isToken(this.header.charCodeAt(this.index))) {
                        break;
                    }
                }
                this._value = this.header.substring(start, this.index);
                return Event.Token;
            }
            case HttpHeaderReader.QUOTED_STRING:
                this.processQuotedString(preserveBackslash);
                return Event.QuotedString;
            case HttpHeaderReader.COMMENT:
                if (!this.processComments) {
                    throw new Error("HTTP_HEADER_COMMENTS_NOT_ALLOWED" + this.index);
                }

                this.processComment();
                return Event.Comment;
            case HttpHeaderReader.SEPARATOR:
                this.index++;
                this._value = String.fromCharCode(c);
                return Event.Separator;
            case HttpHeaderReader.CONTROL:
                this.index++;
                this._value = String.fromCharCode(c);
                return Event.Control;
            default:
                // White space
                throw new Error("HTTP_HEADER_WHITESPACE_NOT_ALLOWED:" + this.index);
        }
    }

    private static createTableType(): { [key: number]: number } {

        const table: { [key: number]: number } = {};

        const controlCharBound = 32;
        for (let i = 0; i < controlCharBound; i++) {
            table[i] = HttpHeaderReader.CONTROL;
        }

        table[127] = HttpHeaderReader.CONTROL;

        // Token
        for (let i = controlCharBound; i < 127; i++) {
            table[i] = HttpHeaderReader.TOKEN;
        }

        // Separator
        for (const c of HttpHeaderReader.SEPARATORS.values()) {
            table[c.charCodeAt(0)] = HttpHeaderReader.SEPARATOR;
        }

        // Comment
        table['('.charCodeAt(0)] = HttpHeaderReader.COMMENT;

        // QuotedString
        table['"'.charCodeAt(0)] = HttpHeaderReader.QUOTED_STRING;

        // White space
        for (const c of HttpHeaderReader.WHITE_SPACE.values()) {
            table[c.charCodeAt(0)] = -1;
        }

        return table;
    }

    private static createTokenTable(): { [key: number]: boolean } {
        const table: { [key: number]: boolean } = {};

        for (let i = 0; i <= 127; i++) {
            table[i] = (HttpHeaderReader.TYPE_TABLE[i] == HttpHeaderReader.TOKEN);
        }

        return table;
    }

    public static readParameters(reader: HttpHeaderReader, fileNameFix = false): Map<string, string> {
        let m = new Map<string, string>();

        while (reader.hasNext()) {
            reader.nextSeparator(';');
            while (reader.hasNextSeparator(';', true)) {
                reader.next();
            }

            if (!reader.hasNext()) {
                break;
            }

            let name = reader.nextToken()?.toString().toLowerCase();
            reader.nextSeparator('=');

            let value;

            if ("filename" === name && fileNameFix) {
                value = reader.nextTokenOrQuotedString(true).toString();
                value = value.substring(value.lastIndexOf('\\') + 1);
            } else {
                value = reader.nextTokenOrQuotedString(false).toString();
            }


            m.set(name, value);
        }

        return m;
    }

    public static appendQuotedIfWhitespace(buffer: string[], s: string) {
        if (/ /.test(s || "")) {
            buffer.push(`"${s}"`)
        } else {
            buffer.push(s)
        }
    }

    public static appendQuotedIfNonToken(b: string[], value: string) {
        if (value) {
            const quote = !HttpHeaderReader.isTokenString(value);
            if (quote) {
                b.push('"');
            }

            HttpHeaderReader.appendEscapingQuotes(b, value);
            if (quote) {
                b.push('"');
            }
        }
    }

    private static isTokenString(s: string): boolean {

        for (let idx = 0; idx < s.length; ++idx) {
            const c = s.charCodeAt(idx);
            if (!HttpHeaderReader.IS_TOKEN[c]) {
                return false;
            }
        }

        return true;
    }

    private static appendEscapingQuotes(b: string[], value: string) {
        for (let i = 0; i < value.length; ++i) {
            const c = value.charAt(i);
            if (c == '"') {
                b.push('\\');
            }

            b.push(c);
        }

    }

    public static parseCookie(header?: string): Cookie | undefined {

        if (!header) {
            return;
        }

        const segments = HttpHeaderReader.splitCookieHeader(header);
        const [pair, ...attributes] = segments;
        const separator = pair.indexOf("=");
        const name = (separator === -1 ? pair : pair.slice(0, separator)).trim();

        if (!name) {
            return undefined;
        }

        const rawValue = separator === -1 ? "" : pair.slice(separator + 1).trim();
        const cookie = new Cookie(name, HttpHeaderReader.unquoteCookieValue(rawValue));

        for (const attribute of attributes) {
            const segment = attribute.trim();
            if (!segment) {
                continue;
            }

            const equals = segment.indexOf("=");
            const key = (equals === -1 ? segment : segment.slice(0, equals)).trim().toLowerCase();
            const value = equals === -1
                ? ""
                : HttpHeaderReader.unquoteCookieValue(segment.slice(equals + 1).trim());

            switch (key) {
                case "comment":
                    cookie.comment = value;
                    break;
                case "domain":
                    cookie.domain = value;
                    break;
                case "max-age": {
                    const maxAge = Number.parseInt(value, 10);
                    if (!Number.isNaN(maxAge)) {
                        cookie.maxAge = maxAge;
                    }
                    break;
                }
                case "path":
                    cookie.path = value;
                    break;
                case "secure":
                    cookie.secure = true;
                    break;
                case "version": {
                    const version = Number.parseInt(value, 10);
                    if (!Number.isNaN(version)) {
                        cookie.version = version;
                    }
                    break;
                }
                case "httponly":
                    cookie.httpOnly = true;
                    break;
                case "expires": {
                    const expiry = new Date(value);
                    if (!Number.isNaN(expiry.getTime())) {
                        cookie.expiry = expiry;
                    }
                    break;
                }
                case "samesite": {
                    const sameSite = Object.values(SameSite)
                        .find(candidate => candidate.toLowerCase() === value.toLowerCase());
                    if (sameSite) {
                        cookie.sameSite = sameSite;
                    }
                    break;
                }
            }
        }

        return cookie;
    }

    private static splitCookieHeader(header: string): string[] {
        const segments: string[] = [];
        let start = 0;
        let quoted = false;
        let escaped = false;

        for (let i = 0; i < header.length; i++) {
            const character = header.charAt(i);

            if (escaped) {
                escaped = false;
            } else if (quoted && character === "\\") {
                escaped = true;
            } else if (character === "\"") {
                quoted = !quoted;
            } else if (character === ";" && !quoted) {
                segments.push(header.slice(start, i));
                start = i + 1;
            }
        }

        segments.push(header.slice(start));
        return segments;
    }

    private static unquoteCookieValue(value: string): string {
        if (value.length >= 2 && value.startsWith("\"") && value.endsWith("\"")) {
            return value.slice(1, -1).replace(/\\([\s\S])/g, "$1");
        }

        return value;
    }
}
