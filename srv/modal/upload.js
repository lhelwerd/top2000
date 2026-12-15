import * as d3 from "d3";
import Data from "../data.js";
import Modal from "./index.js";

export default class UploadModal extends Modal {
    MODAL_ID = "upload";

    constructor(state, load, fetch) {
        super();
        this.state = state;
        this.load = load;
        this.fetch = fetch;

        this.dataKey = (data) => `${data.year}-${data.getColumns()}`;

        this.loadState();
    }

    loadState() {
        try {
            const rawData = globalThis.localStorage.getItem("data");
            if (rawData !== null) {
                for (const data of Object.values(JSON.parse(rawData))) {
                    this.addData(data).catch((error) => console.error(error));
                }
            }
        }
        catch (error) {
            console.error(error);
        }
    }

    async addData(rawData) {
        const data = new Data(rawData, this.state.locale, "upload");
        delete this.state.yearSearch[data.year];
        const columns = new Set(data.getColumns());
        if (columns.isSupersetOf(new Set(this.state.data.getColumns()))) {
            this.state.yearData[data.year] = data;
            this.state.uploadData[this.dataKey(data)] = data;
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
            .classed("is-clickable has-text-danger", d => d === "reset")
            .on("click", (_, d) => {
                if (d === "reset") {
                    this.state.uploadData = {};
                    this.state.yearData = {};
                    this.state.yearSearch = {};
                    this.update(head, rows, this.state.data.year);
                }
            })
            .text(d => this.state.locale.message("upload", d, d));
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

        const uploadFile = (dump) => {
            if (!dump) {
                file.classed("is-error", true);
                return;
            }
            dump.text().then((rawData) => {
                try {
                    this.addData(JSON.parse(rawData)).then((data) => {
                        this.update(head, rows, data.year);
                        file.classed("is-error", false);
                    }).catch(() => {
                        file.classed("is-error", true);
                    });
                }
                catch {
                    file.classed("is-error", true);
                }
            }).catch(() => {
                file.classed("is-error", true);
            });
        };
        input.on("change", (event) => uploadFile(event.target.files[0]));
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
                uploadFile(event.dataTransfer.files[0]);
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
                        .attr("href", data => `#/${data.year}`)
                        .on("click", () => this.close())
                        .text(data => data.year);
                    row.append("td")
                        .append("div")
                        .classed("tags", true);
                    row.append("td")
                        .classed("origin", true);
                    row.append("td")
                        .classed("is-clickable", true)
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
                .text(c => c);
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
        if (year === this.state.data.year) {
            const data = await this.fetch(year);
            this.load(data).enable(this.load, this.fetch);
        }
    }
}
