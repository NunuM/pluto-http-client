import stream from "node:stream";
import {MediaType} from "../media-type";
import {MultiValueMap} from "../../utils/collections";
import {Cookie} from "../cookie";
import {MultiValueMapType} from "../header";
import {Readable, Transform, Writable} from "stream";
import {Unmarshal} from "../../framework/unmarshal";
import {Buffer} from "buffer";
import {EntityTag} from "../entity-tag";
import {ResponseContext, StatusType} from "../response";


export class NodeResponse implements ResponseContext {

    private _reader: stream.Readable;
    private _mediaType?: MediaType;
    private _cookies?: MultiValueMap<Cookie>;
    private _etag?: EntityTag;
    private _bodyUsed = false;

    constructor(private _headers: MultiValueMapType,
                response: Readable,
                private _statusCode: number = -1) {
        this._reader = response;
    }

    /**
     * @inheritDoc
     */
    getHeaders(): MultiValueMapType {
        return this._headers
    }

    /**
     * @inheritDoc
     */
    getCookies(): MultiValueMap<Cookie> {

        if (!this._cookies) {
            const cookies = new MultiValueMap<Cookie>();
            this._cookies = cookies;

            if (Array.isArray(this._headers['set-cookie'])) {
                this._headers['set-cookie'].forEach((c) => {
                    const someCookie = Cookie.fromString(c);
                    if (someCookie) {
                        cookies.add(someCookie);
                    }
                });
            }
        }

        return this._cookies;
    }

    /**
     * @inheritDoc
     */
    getDate(): Date | undefined {
        if (this._headers["date"]) {
            // @ts-ignore
            return new Date(this._headers["date"])
        }
    }

    /**
     * @inheritDoc
     */
    getHeaderString(key: string): string {
        return (this._headers[key.toLowerCase()] || "").toString();
    }

    /**
     * @inheritDoc
     */
    getLastModified(): Date | undefined {
        if (this._headers["last-modified"]) {
            // @ts-ignore
            return new Date(this._headers["last-modified"])
        }
    }

    /**
     * @inheritDoc
     */
    getMediaType(): MediaType | undefined {
        if (!this._mediaType) {
            try {
                // @ts-ignore
                this._mediaType = MediaType.fromString(this._headers["content-type"]);
            } catch (e) {
                console.debug("Error parsing Media-Type:", e);
            }
        }

        return this._mediaType;
    }

    /**
     * @inheritDoc
     */
    getEtag(): EntityTag | undefined {
        if (!this._etag) {
            try {
                // @ts-ignore
                this._etag = EntityTag.fromString(this._headers['etag'])
            } catch (e) {
                if (process.env.PLUTO_DEBUG) {
                    console.debug("Error parsing ETAG:", e);
                }
            }
        }

        return this._etag;
    }

    /**
     * @inheritDoc
     */
    getStatus(): number {
        return this._statusCode;
    }

    /**
     * @inheritDoc
     */
    getStatusInfo(): StatusType {
        return new StatusType(this.getStatus());
    }

    /**
     * @inheritDoc
     */
    readEntity<T>(unmarshaller: Unmarshal<T>): Promise<T>;

    /**
     * @inheritDoc
     */
    readEntity(writable: Writable): Writable;

    /**
     * @inheritDoc
     */
    readEntity<T>(unmarshaller: Writable | Unmarshal<T>): Writable | Promise<T> {

        if (unmarshaller instanceof Writable) {
            return this.consumeReader().pipe(unmarshaller);
        }

        let reader: Readable;
        try {
            reader = this.consumeReader();
        } catch (error) {
            return Promise.reject(error);
        }

        return new Promise((resolve, reject) => {

            const buff: Buffer[] = [];
            let settled = false;

            const fail = (error: Error) => {
                if (!settled) {
                    settled = true;
                    reject(error);
                }
            };

            const complete = (chunks: Buffer[]) => {
                if (settled) {
                    return;
                }

                settled = true;
                Promise.resolve()
                    .then(() => unmarshaller.unmarshal(Buffer.concat(chunks), this.getMediaType()))
                    .then(resolve, reject);
            };

            if (reader.readableEnded) {
                complete([]);
                return;
            }

            reader.once('error', fail);

            reader.on('data', (chunk: Buffer | string) => {
                buff.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            });

            reader.once('end', () => {
                complete(buff);
            });

            reader.once('close', () => {
                if (!reader.readableEnded) {
                    fail(new Error("Response stream closed before the body was fully read"));
                }
            });
        });
    }

    /**
     * @inheritDoc
     */
    pipe(transformer: Transform) {
        this._reader = this._reader.pipe(transformer);
    }

    /**
     * @inheritDoc
     */
    close(): void {
        this._reader.destroy();
    }

    private consumeReader(): Readable {
        if (this._bodyUsed) {
            throw new Error("Response body has already been consumed");
        }

        if (this._reader.destroyed) {
            throw new Error("Response body is closed");
        }

        this._bodyUsed = true;
        return this._reader;
    }

}
