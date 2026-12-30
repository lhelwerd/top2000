import * as d3 from "d3";
import { Tab } from "./index.js";
import { toggleInfoCell } from "../info.js";
import "./table.scss";

export default class Table extends Tab {
    constructor(state, format, search, scroll) {
        super();

        this.state = state;
        this.locale = this.state.locale;
        this.data = this.state.data;

        this.format = format;

        this.search = search;
        this.scroll = scroll;
    }

    create() {
        const table = d3.select("#container")
            .append("div")
            .attr("id", "table")
            .classed("is-overflow-x-clip", true)
            .append("table")
            .classed("table main is-narrow is-hoverable is-striped is-fullwidth",
                true
            );

        const head = table.append("thead");

        head.append("tr")
            .selectAll("th")
            .data([...this.data.trackColumns, "search"])
            .join("th")
            .each((d, i, nodes) => {
                const cell = d3.select(nodes[i]);
                if (d === "current") {
                    cell.append("a")
                        .attr("href", this.format.tabUrl(this.data.latest_year,
                            { year: true }
                        ))
                        .text(this.data.latest_year);
                }
                else if (d === "search") {
                    cell.append("a")
                        .attr("href", this.format.tabUrl("search",
                            { activate: true }
                        ))
                        .text(String.fromCodePoint(0x1f50e));
                }
                else {
                    cell.text(this.locale.message("columns", d, this.data.fields[d].column));
                }
            });
        const rows = table.append("tbody").selectAll("tr")
            .data(this.data.tracks)
            .join("tr")
            .classed("is-clickable", true)
            .classed("is-hour-start", (_, i) => {
                const timestamp = this.data.getRawField("timestamp", i);
                return timestamp &&
                    i - this.data.direction in this.data.tracks &&
                    new Date(timestamp).getHours() !== new Date(this.data.getRawField("timestamp", i - this.data.direction)).getHours();
            })
            .each((d, i, nodes) => this.scroll.setCurrent(d, i, nodes));
        const infoParams = {
            format: this.format,
            locale: this.locale,
            state: this.state,
            scroll: this.scroll,
            search: this.search
        };
        const state = this.state;
        rows.on("click", function(_, d) {
            toggleInfoCell(infoParams, this, d);
            state.autoscroll = false;
        });
        rows.selectAll("td")
            .data((_, i) => new Array(this.data.trackColumns.length + 1).fill(i))
            .join("td")
            .text((pos, i) => i === this.data.trackColumns.length ? "\u25b6" :
                this.data.getField(this.data.trackColumns[i], pos)
            );
    }
}
