import * as d3 from "d3";
import Data from "../data.js";
import Modal from "./index.js";
import "./upload.scss";

export default class UploadModal extends Modal {
    MODAL_ID = "upload";

    constructor(state, format, load, fetch) {
        super();
        this.state = state;
        this.format = format;

        this.load = load;
        this.fetch = fetch;

        this.dataKey = (data) => `${data.year}-${data.getColumns()}`;
    }

    async loadState() {
        try {
            const rawData = globalThis.localStorage.getItem("data");
            if (rawData !== null) {
                for (const parsedData of Object.values(JSON.parse(rawData))) {
                    await this.addData(parsedData);
                }
            }
        }
        catch (error) {
            console.error(error);
        }
    }

    async addData(parsedData, origin = "upload") {
        const data = new Data(parsedData, this.state.locale, origin);
        delete this.state.yearSearch[data.year];
        const columns = new Set(data.getColumns());
        if (columns.isSupersetOf(new Set(this.state.data.getColumns()))) {
            this.state.yearData[data.year] = data;
            this.state.uploadData[this.dataKey(data)] = data;
            if (data.year === this.state.data.year) {
                this.state.data = data;
            }
        }
        else {
            const parent = await this.fetch(data.year);
            parent.addExtraData(data);
            this.state.uploadData[this.dataKey(data)] = data;
        }
        return data;
    }

    removeData(data) {
        if (!this.state.yearData[data.year]?.removeExtraData(data)) {
            delete this.state.yearData[data.year];
        }
        delete this.state.uploadData[this.dataKey(data)];
    }

    createContent(modal, container) {
        const box = container.append("box")
            .classed("box", true);

        const file = box.append("div")
            .classed("file is-large is-boxed", true);
        const label = file.append("label")
            .classed("file-label", true);
        label.append("input")
            .classed("file-input", true)
            .attr("type", "file")
            .attr("accept", ".json,application/json");
        const text = label.append("span")
            .classed("file-cta", true);
        text.append("span")
            .classed("file-icon", true)
            .text(String.fromCodePoint(0x1f4e4));
        text.append("span")
            .classed("file-label", true)
            .text(`[ ${this.state.locale.message("upload", "label")} ]`);
        const table = box.append("div")
            .classed("details", true)
            .append("table")
            .classed("table is-fullwidth is-narrow is-hoverable is-striped",
                true
            );
        const head = table.append("thead")
            .classed("is-hidden", true)
            .append("tr")
            .selectAll("th")
            .data(["year", "columns", "origin", "reset"])
            .join("th")
            .each((d, i, nodes) => {
                let cell = d3.select(nodes[i]);
                if (d === "reset") {
                    cell = cell.append("a")
                        .classed("has-text-danger", true)
                        .on("click", () => {
                            this.state.uploadData = {};
                            this.state.yearData = {};
                            this.state.yearSearch = {};
                            this.update(head, rows, this.state.data.year);
                        })
                }
                cell.text(d => this.state.locale.message("upload", d, d));
            });
        const rows = table.append("tbody");
    }

    open(closeCallback = null) {
        super.open(closeCallback);

        const box = d3.select("#upload .box");
        const file = box.select(".file");
        const input = box.select(".file-input");
        const text = box.select(".file-cta");
        const head = box.select(".table thead");
        const rows = box.select(".table tbody");

        this.update(head, rows);

        const uploadFile = async (dump) => {
            if (!dump) {
                throw new Error("No file uploaded");
            }
            const rawData = await dump.text();
            const data = await this.addData(JSON.parse(rawData));
            this.update(head, rows, data.year);
        };
        input.on("change", (event) => uploadFile(event.target.files[0])
            .catch(() => file.classed("is-error", true))
        );
        file.on("dragenter", (event) => {
            // Adjust the display to show we are a proper drop zone
            event.stopPropagation();
            event.preventDefault();
        })
            .on("dragover", (event) => {
                event.stopPropagation();
                event.preventDefault();
                text.classed("drag", true);
            })
            .on("drop", (event) => {
                event.stopPropagation();
                event.preventDefault();
                uploadFile(event.dataTransfer.files[0])
                    .catch(() => file.classed("is-error", true));
            });
    }

    update(head, rows, changedYear = null) {
        this.storeState(changedYear).then(() => {
            head.classed("is-hidden", Object.keys(this.state.yearData).length === 0)
            const sortedData =
                d3.sort(
                    d3.rollup([
                        // Deduplicate
                        ...Object.values(this.state.yearData),
                        ...Object.values(this.state.uploadData)
                    ], d => d[0], data => this.dataKey(data)).values(),
                    data => [data.year, data.getColumns()]
                );
            const updateRows = rows.selectAll("tr")
                .data(sortedData, data => this.dataKey(data))
                .join(enter => {
                    const row = enter.append("tr");
                    row.append("td")
                        .append("a")
                        .attr("href",
                            data => this.format.tabUrl(data.year, { year: true })
                        )
                        .on("click", () => this.close())
                        .text(data => data.year);
                    row.append("td")
                        .append("div")
                        .classed("tags", true);
                    row.append("td")
                        .classed("origin", true);
                    row.append("td")
                        .append("a")
                        .on("click", (_, data) => {
                            this.removeData(data);
                            this.update(head, rows, data.year);
                        })
                        .text(String.fromCodePoint(0x1f5d1));
                    return row;
                });
            updateRows.select(".tags")
                .selectAll("span")
                .data(data => data.getColumns(), c => c)
                .join(enter => enter.append("span")
                    .classed("tag", true)
                )
                .text(c => this.state.locale.message("columns", c, c));
            updateRows.select(".origin")
                .text(data => this.state.locale.message("upload-origin",
                    data.origin,
                    data.origin
                ));
        }).catch(error => console.error(error));
    }

    async storeState(year = null) {
        globalThis.localStorage.setItem("data",
            JSON.stringify(this.state.uploadData)
        );
        await this.trackState(year);
    }

    async trackState(year) {
        if (year === this.state.data.year) {
            const data = await this.fetch(year);
            const tabs = await this.load(data);
            tabs.enable(this.load, this.fetch);
        }
    }

    async loadHash(hash) {
        const { tracks, columns } = await this._decodeUrl(hash);
        const data = {
            year: this.state.data.latest_year || this.state.data.year,
            positions: d3.range(1, tracks.length + 1, 1),
            keys: [],
            tracks,
            columns
        };
        await this.addData(data, "url");
        await this.storeState(data.year);
        globalThis.history.pushState({
            modalClosed: "upload",
        }, "", this.format.tabUrl(data.year, { year: true }));
        this.close();
    }

    async _decodeUrl(hash) {
        const pairs = await Promise.all(d3.pairs(hash.split("/"))
            .map(async ([parameter, values]) => {
                if (parameter === "delta") {
                    return ["timestamp", await this._decodeVarints(values)];
                }
                throw new Error(`Cannot decode parameter ${parameter}`);
            })
        );
        if (!pairs?.[0]?.[1]) {
            throw new Error("No decoded parameters");
        }
        const tracks = Array.from({ length: pairs[0][1].length },
            (_, i) => Object.fromEntries(pairs.map(
                ([parameter, values]) => [parameter, values[i]])
            )
        );
        return {
            tracks,
            columns: Object.fromEntries(
                pairs.map(([parameter, _]) => [parameter, parameter])
            )
        };
    }

    async _decodeVarints(values, resolution = 60000) {
        const decoded = Uint8Array.fromBase64(values, {
            alphabet: "base64url",
            lastChunkHandling: "loose"
        });
        const stream = new DecompressionStream("deflate-raw");
        const writer = stream.writable.getWriter();
        await writer.ready;
        const write = (async () => {
            await writer.write(decoded);
            await writer.close();
        })();

        const bytes = await this._readStream(stream);
        await write;

        let index = 0;
        const [first, base] = ["first", "base"].map((value) => {
            if (bytes.length <= index) {
                throw new Error(`URL payload does not contain ${value} length`);
            }
            const length = bytes[index];
            index++;
            if (bytes.length < index + length) {
                throw new Error(`URL payload does not contain ${value}`);
            }
            const field = bytes.subarray(index, index + length);
            index += length;
            let number = 0;
            for (const byte of field) {
                number = (number << 8) | byte;
            }
            return this._decodeZigZag(number);
        });

        const numbers = [];
        let previous = first * resolution;
        while (index < bytes.length) {
            let number = 0;
            let shift = 0;
            let byte;
            do {
                byte = bytes[index];
                index++;
                if (byte === 0xff && shift === 0) {
                    if (index >= bytes.length) {
                        throw new Error('Varint indicator at end of payload');
                    }
                    byte = bytes[index];
                    index++;
                }
                else if (shift === 0) {
                    // Small numbers
                    number = byte;
                    break;
                }
                // Varint
                number |= (byte & 0x7f) << shift;
                shift += 7;
            } while ((byte & 0x80) !== 0);
            number = shift === 0 ? number : this._decodeZigZag(number);

            number = resolution * (base + number) + previous;
            numbers.push(number);
            previous = number;
        }

        numbers.reverse();
        return [...numbers, first * resolution];
    }

    _decodeZigZag(number) {
        return number % 2 === 0 ? number >> 1 : -((number + 1) >> 1);
    }

    async _readStream(stream) {
        const chunks = [];
        let totalLength = 0;
        for await (const chunk of stream.readable) {
            chunks.push(chunk);
            totalLength += chunk.byteLength;
        }

        const bytes = new Uint8Array(totalLength);
        let offset = 0;
        for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.byteLength;
        }
        return bytes;
    }
}
