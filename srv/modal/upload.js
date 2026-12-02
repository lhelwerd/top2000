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
        table.append("thead")
            .classed("is-hidden", true)
            .append("tr")
            .selectAll("th")
            .data(["year", "columns", "reset"])
            .join("th")
            .text(d => this.state.locale.message("upload", d, d));
        table.append("tbody");
    }

    open(closeCallback = null) {
        super.open(closeCallback);

        const box = d3.select("#upload .box");
        const file = box.select(".file");
        const input = box.select(".file-input");
        const text = box.select(".file-cta");
        const head = box.select(".table thead");
        const rows = box.select(".table tbody");

        const updateRows = () => {
            head.classed("is-hidden", Object.keys(this.state.yearData).length === 0)
            rows.selectAll("tr")
                .data(Object.keys(this.state.yearData))
                .join(enter => {
                    const row = enter.append("tr");
                    row.append("td")
                        .append("a")
                        .attr("href", y => `#/${y}`)
                        .on("click", () => this.close())
                        .text(y => y);
                    row.append("td").text(y => Object.values(this.state.yearData[y].columns || []).join(", "));
                    row.append("td")
                        .classed("is-clickable", true)
                        .on("click", (_, y) => {
                            delete this.state.yearData[y];
                            globalThis.localStorage.setItem("data", JSON.stringify(this.state.yearData));
                            updateRows();
                            if (Number(y) === this.state.data?.latest_year) {
                                globalThis.location.reload();
                            }
                        })
                        .text(String.fromCodePoint(0x1f5d1));
                });
        };
        updateRows();

        const uploadFile = (dump) => {
            if (!dump) {
                file.classed("is-error", true);
                return;
            }
            dump.text().then((rawData) => {
                try {
                    const data = JSON.parse(rawData);
                    this.state.yearData[data.year] = new Data(data, this.state.locale);
                    globalThis.localStorage.setItem("data", JSON.stringify(this.state.yearData));
                    updateRows();
                    file.classed("is-error", false);
                    this.load(this.state.yearData[data.year]).enable(this.load, this.fetch);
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
}
