import MiniSearch from "minisearch";
import * as d3 from "d3";
import { toggleInfoCell } from "../info.js";
import Modal from "./index.js";

export default class SearchModal extends Modal {
    MODAL_ID = "search";

    constructor(state, scroll, fetch) {
        super();
        this.state = state;
        this.locale = state.locale;
        this.data = state.data;

        this.scroll = scroll;

        this.fetch = fetch;
        this.yearSearch = {};

        this.createSearch(this.data.year);

        this.artistFields = {
            position: (data, d) => `${data.artists[d][0]}.`,
            artist: (data, d) => d3.mode(data.artists[d], t => data.findTrack(t).artist),
            title: (data, d) => `(${data.artists[d].length}\u00d7)`,
        };
    }

    createSearch(year, callback = null) {
        if (this.yearSearch[year]) {
            return;
        }
        this.fetch(year).then((data) => {
            const search = new MiniSearch({
                fields: ['position', 'artist', 'title'],
                storeFields: [],
                extractField: (i, fieldName) => {
                    if (fieldName === 'id') {
                        return i;
                    }
                    if (fieldName === 'position') {
                        return Number.isInteger(i) ? data.positions[i] : data.artists[i][0];
                    }
                    if (fieldName === 'title') {
                        return Number.isInteger(i) ? data.tracks[i].title : "";
                    }
                    return Number.isInteger(i) ? data.tracks[i][fieldName] :
                        data.findTrack(data.artists[i][0])[fieldName];
                }
            });

            for (const [key, value] of Object.entries(data)) {
                if (key === "positions") {
                    search.addAllAsync(d3.range(value.length));
                }
                else if (key === "artists") {
                    search.addAllAsync(Object.keys(value));
                }
            }
            this.yearSearch[year] = search;
            if (callback) {
                callback();
            }
        });
    }

    createContent(modal, container) {
        const input = this.createBox(container, {
            filter: (r) => Number.isInteger(r.id),
            fuzzy: 0.2,
            prefix: true
        }, ([r, y]) => {
            this.state.autoscroll = false;
            globalThis.history.pushState({ modalClosed: "search" }, "",
                `#/${y}/${this.data.positions[r.id]}`
            );
            this.close();
            const posNode = this.scroll.scrollPositionRow(this.data.positions[r.id]);
            if (posNode) {
                // Expand info
                toggleInfoCell(
                    {
                        state: this.state,
                        scroll: this.scroll,
                        search: this
                    },
                    posNode, null, false
                );
            }
        }, true);
        input.on("keydown", (event) => {
            if (event.key === "Escape") {
                this.close();
            }
        });
    }

    createBox(container, searchOptions, handleClick, advanced = false) {
        const box = container.append("div")
            .classed("box", true);
        const control = box.append("p")
            .classed("control has-icons-left", true);
        const input = control.append("input")
            .classed("input is-large", true)
            .attr("type", "search");
        control.append("span")
            .classed("icon is-left", true)
            .text(String.fromCodePoint(0x1f50e));

        const getYears = advanced && this.data.old_data_available ?
            this.createAdvanced(box, () => performSearch(input.node().value)) :
            () => [this.data.year];

        const results = box.append("div")
            .classed("details", true)
            .append("table")
            .classed("table search is-fullwidth is-narrow is-hoverable is-striped",
                true
            )
            .append("tbody");

        const performSearch = (text) => {
            this.performSearch(results, text, searchOptions, handleClick, getYears());
            input.node().scrollIntoView({
                behavior: "instant", block: "center", container: "nearest"
            });
        };
        input.on("input", (event) => {
            performSearch(event.target.value);
        });

        return input;
    }

    createAdvanced(box, performSearch) {
        const latestYear = this.data.latest_year || this.data.year;
        const values = Array.from({ length: latestYear - this.data.first_year + 1 }, (_, i) => latestYear - i);

        const panel = box.append("div")
            .classed("panel is-size-7", true);
        const heading = panel.append("p")
            .classed("panel-heading has-background-inherit", true)
            .append("div")
            .classed("columns is-mobile is-vcentered", true);

        heading.append("span")
            .classed("column is-narrow", true)
            .text(this.locale.message("search", "advanced-years"));

        const selects = heading.append("span")
            .classed("column radios", true)
            .selectAll("label")
            .data([
                {
                    id: "current",
                    hidden: true,
                    select: new Set([this.data.year]),
                },
                {
                    id: "previous",
                    hidden: true,
                    select: new Set([this.data.year, this.data.year - 1]),
                },
                {
                    id: "all",
                    hidden: true,
                    select: new Set(values),
                },
                {
                    id: "custom",
                    hidden: false,
                },
            ])
            .join("label")
            .classed("radio", true);

        const toggleAdvanced = (hidden = null) => {
            if (hidden === null) {
                hidden = !years.classed("is-hidden");
            }
            years.classed("is-hidden", hidden);
            toggle.text(hidden ? "\u25b6" : "\u25bc");
        }

        selects.append("input")
            .attr("type", "radio")
            .attr("name", "search-advanced-years-select")
            .property("checked", d => d.id === "current" ? true : null)
            .on("change", (ev, d) => {
                toggleAdvanced(d.hidden);
                if (d.select) {
                    years.select("input")
                        .property("checked", v => d.select.has(v));
                    d.select.forEach(y => this.createSearch(y, performSearch));
                    performSearch();
                }
            });
        selects.append("span")
            .text(d => this.locale.message("search-advanced-years", d.id, d.id));

        const toggle = heading.append("div")
            .classed("column is-narrow is-clickable", true)
            .on("click", () => toggleAdvanced())
            .text("\u25b6");

        const years = panel.selectAll("label.panel-block")
            .data(values)
            .join("label")
            .classed("panel-block is-hidden", true);
        years.append("input")
            .attr("type", "checkbox")
            .attr("name", "search-advanced-years")
            .property("checked", d => d === this.data.year ? true : null)
            .on("change", (ev, d) => {
                selects.filter(d => d.id === "custom")
                    .select("input")
                    .property("checked", true);
                if (ev.target.checked) {
                    this.createSearch(d, performSearch);
                }
                performSearch();
            });
        years.append("span")
            .text(d => d);

        return () => years.selectAll("input:checked").data();
    }

    open(closeCallback = null) {
        super.open(closeCallback);
        const input = d3.select("#search input.input").node();
        input.focus();
        input.select();
    }

    performSearch(results, text, searchOptions, handleClick, years = null) {
        if (years === null) {
            years = [this.data.year];
        }
        const yearData = y => y === this.data.year ? this.data : this.state.yearData[y];
        const docs = [];
        for (const year of years) {
            if (!this.yearSearch[year]) {
                continue;
            }
            docs.push(...this.yearSearch[year].search(text, {
                ...searchOptions,
                filter: (r) => year === this.data.year || (Number.isInteger(r.id) && years.every(y => y <= year || !yearData(year).tracks[r.id][y]))
            }).map(doc => [year, doc]));
        }
        const searchColumns = ["position", "artist", "title"];
        if (years.length > 1) {
            const weight = ([y, r]) => -(r.score - (this.data.year - y) / (this.data.year - this.data.first_year + 1));
            docs.sort((a, b) => weight(a) - weight(b));
            searchColumns.push("year");
        }

        results.selectAll("tr")
            .data(docs.slice(0, 10))
            .join(enter => enter.append("tr")
                .classed("is-clickable", true)
            )
            .on("click", function(_, [y, r]) {
                handleClick([r, y], results, text);
            })
            .selectAll("td")
            .data(([y, r]) => new Array(searchColumns.length).fill([y, r.id]))
            .join("td")
            .text(([y, d], i) => {
                if (searchColumns[i] === "year") {
                    return y;
                }
                const data = yearData(y);
                return Number.isInteger(d) ?
                    data.fields[searchColumns[i]].field(data.tracks[d],
                        data.positions[d],
                        data.keys[d]
                    ) :
                    this.artistFields[searchColumns[i]](data, d);
            });
    };
}
