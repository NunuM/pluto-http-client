import {Filter, FilterOrder} from "../filter";
import {RequestContext} from "../request-context";
import {ResponseContext} from "../response";
import {PassThrough, TransformCallback} from "stream";
import util from "util";
import {Buffer} from "buffer";

type LoggerFn = (msg: string) => void;

export class LoggingFilter implements Filter {

    constructor(private loggerFn: LoggerFn) {
    }

    filter(requestContext: RequestContext, responseContent?: ResponseContext) {
        this.loggerFn(`URL:${requestContext.url().toString()}\tMethod:${requestContext.method()}\tStatus:${responseContent?.getStatus()}`);
    }

    order(): FilterOrder {
        return FilterOrder.PostRequest;
    }

    equals(other: any): boolean {
        return this == other;
    }
}


class BodyLoggingFilter implements Filter {

    private readonly _loggerFn: LoggerFn;
    private readonly _order: FilterOrder;

    constructor(loggerFn: LoggerFn, order: FilterOrder) {
        this._loggerFn = loggerFn;
        this._order = order;
    }

    filter(requestContext: RequestContext, responseContext?: ResponseContext) {

        const stream = new LoggingBodyStream();

        if (this._order < 0) {
            requestContext.pipe(stream);

            stream.once('end', () => {

                this._loggerFn(
                    util.format("URL: %s\t Method: %s\t Body:%s",
                        requestContext.url().toString(),
                        requestContext.method(),
                        stream.body)
                );
            });


        } else {
            responseContext?.pipe(stream);

            stream.once('end', () => {
                this._loggerFn(
                    util.format("URL: %s\t Method: %s\tStatus:%s\t Body:%s",
                        requestContext.url().toString(),
                        requestContext.method(),
                        responseContext?.getStatus(),
                        stream.body)
                );
            });
        }

    }

    equals(other: any): boolean {
        return this == other;
    }

    order(): FilterOrder {
        return this._order;
    }

}

class LoggingBodyStream extends PassThrough {

    private static readonly MAX_CAPTURED_BYTES = 1024 * 1024;

    private readonly _data: Buffer[] = [];
    private _capturedBytes = 0;
    private _truncated = false;

    constructor() {
        super();
    }

    _transform(chunk: Buffer | string, encoding: BufferEncoding, callback: TransformCallback) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
        const remaining = LoggingBodyStream.MAX_CAPTURED_BYTES - this._capturedBytes;

        if (remaining > 0) {
            const captured = buffer.subarray(0, remaining);
            this._data.push(captured);
            this._capturedBytes += captured.length;
        }

        if (buffer.length > remaining) {
            this._truncated = true;
        }

        super._transform(chunk, encoding, callback);
    }

    get body(): string {
        const body = Buffer.concat(this._data).toString("utf8");
        return this._truncated ? `${body}\n...[body truncated]` : body;
    }
}


export class LoggingRequestBodyFilter extends BodyLoggingFilter {
    constructor(loggerFn: (msg: string) => void) {
        super(loggerFn, FilterOrder.PreRequest);
    }
}

export class LoggingResponseBodyFilter extends BodyLoggingFilter {
    constructor(loggerFn: (msg: string) => void) {
        super(loggerFn, FilterOrder.PostRequest);
    }
}
