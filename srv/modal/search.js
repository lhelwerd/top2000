import MiniSearch from "minisearch";
import * as d3 from "d3";
import Modal from "./index.js";
import "./search.scss";

export default class SearchModal extends Modal {
    MODAL_ID = "search";

    constructor(state, format, scroll, fetch) {
        super();
        this.state = state;
        this.locale = state.locale;
        this.data = state.data;

        this.format = format;
        this.scroll = scroll;

        this.fetch = fetch;

        this.concurrency = 0;

        this.position = (data, d) => Number.isInteger(d) ?
            data.positions[d] : data.artists[d][0];
        this.artistFields = {
            position: (data, d) => `${data.artists[d][0]}.`,
            artist: (data, d) => d3.mode(data.artists[d], t => data.findTrack(t).artist),
            title: (data, d) => `(${data.artists[d].length}\u00d7)`,
        };
    }

    async createSearch(year) {
        if (this.state.yearSearch[year]) {
            return;
        }
        const data = await this.fetch(year);
        const search = new MiniSearch({
            fields: ['position', 'artist', 'title'],
            storeFields: [],
            extractField: (i, fieldName) => {
                if (fieldName === 'id') {
                    return i;
                }
                if (fieldName === 'position') {
                    return this.position(data, i);
                }
                if (fieldName === 'title') {
                    return Number.isInteger(i) ? data.tracks[i].title : "";
                }
                return Number.isInteger(i) ? data.tracks[i][fieldName] :
                    data.findTrack(data.artists[i][0])[fieldName];
            }
        });

        const promises = [];
        for (const [key, value] of Object.entries(data)) {
            let docs = [];
            if (key === "positions") {
                docs = d3.range(value.length);
            }
            else if (key === "artists") {
                docs = Object.keys(value);
            }
            if (docs.length) {
                promises.push(search.addAllAsync(docs));
            }
        }
        await Promise.all(promises);
        this.state.yearSearch[year] = search;
    }

    createContent(modal, container) {
        const handleClick = ([r, y]) => {
            this.fetch(y).then(data => {
                this.state.autoscroll = false;
                const position = this.position(data, r.id);
                globalThis.history.pushState({
                    modalClosed: "search",
                    expandInfoCell: true,
                }, "", this.format.tabUrl(y, { year: true }, { extra: position }));
                this.close();
            }).catch(error => console.error(error));
        };
        const input = this.createBox(container, {
            filter: (r) => Number.isInteger(r.id),
            fuzzy: 0.2,
            prefix: true
        }, {
            advanced: true,
            close: true,
            handleClick,
        });
        input.on("keydown", (event) => {
            if (event.key === "Escape") {
                this.close();
            }
            else if (event.key === "Enter" && !event.isComposing) {
                input.node().blur();
            }
        });
    }

    createBox(container, searchOptions, {
        advanced = false,
        close = true,
        handleClick
    }) {
        const box = container.append("search")
            .classed("box", true);
        const control = box.append("p")
            .classed("control is-large has-icons-left", true)
            .classed("has-icons-right", close);
        const input = control.append("input")
            .classed("input is-large", true)
            .attr("type", "search");
        control.append("span")
            .classed("icon is-left", true)
            .text(String.fromCodePoint(0x1f50e));
        if (close) {
            control.append("span")
                .classed("icon is-right modal-close is-large", true)
                .on("click", () => this.close());
        }

        const filters = box.append("div");

        const results = box.append("div")
            .classed("details", true)
            .append("table")
            .classed("table search is-fullwidth is-narrow is-hoverable is-striped",
                true
            );
        results.append("thead")
            .append("tr");
        results.append("tbody");

        const performSearch = async (text, promise = Promise.resolve()) => {
            if (text === "") {
                this.fillSearchResults(results, text, [], handleClick, {});
            }
            else {
                this.concurrency++;
                control.classed("is-loading", true);
                await promise;
                await this.performSearch(results, text, searchOptions, handleClick, getYears());
                this.concurrency--;
                control.classed("is-loading", this.concurrency > 0);
                toggleAdvanced(true);
            }
            input.node().scrollIntoView({
                behavior: "instant", block: "center", container: "nearest"
            });
        };
        input.on("input", (event) => {
            performSearch(event.target.value)
                .catch(error => console.error(error));
        });

        const [getYears, toggleAdvanced] = advanced && this.data.old_data_available ?
            this.createAdvanced(filters,
                async (promise = Promise.resolve()) => await performSearch(
                    input.node().value, promise
                )
            ) :
            [() => [this.data.year], (_) => null];

        return input;
    }

    createAdvanced(box, performSearch) {
        const latestYear = this.data.latest_year || this.data.year;
        const values = Array.from({ length: latestYear - this.data.first_year + 1 }, (_, i) => latestYear - i);

        const panel = box.append("div")
            .classed("panel is-size-7", true);
        const heading = panel.append("p")
            .classed("panel-heading", true)
            .append("div")
            .classed("columns is-mobile is-vcentered", true);

        heading.append("div")
            .classed("column is-narrow", true)
            .text(this.locale.message("search", "advanced-years"));

        const custom = {
            id: "custom",
            hidden: false,
            class: "is-success"
        };
        const selects = heading.append("div")
            .classed("column", true)
            .append("div")
            .classed("buttons has-addons", true)
            .selectAll("button")
            .data([
                {
                    id: "current",
                    hidden: true,
                    select: new Set([this.data.year]),
                    class: "is-info"
                },
                {
                    id: "previous",
                    hidden: true,
                    select: new Set([this.data.year, this.data.year - 1]),
                    class: "is-link"
                },
                {
                    id: "all",
                    hidden: true,
                    select: new Set(values),
                    class: "is-primary"
                },
                custom
            ])
            .join("button")
            .classed("button", true);
        const yearBlock = panel.append("div")
            .classed("panel-block is-hidden", true)

        const toggleAdvanced = (hidden = null) => {
            if (hidden === null) {
                hidden = !yearBlock.classed("is-hidden");
            }
            yearBlock.classed("is-hidden", hidden);
            toggle.text(hidden ? "\u25b6" : "\u25bc");
        }

        const toggleButton = async (d, search = true) => {
            selects.attr("class", b => b.id === d.id ?
                `button is-selected ${b.class}` : "button"
            );
            toggleAdvanced(d.hidden);
            if (d.select) {
                years.select("input")
                    .property("checked", v => d.select.has(v));
                if (search) {
                    await performSearch();
                }
                await Promise.all([...d.select].map(async (y) => {
                    const promise = this.createSearch(y);
                    await (search ? performSearch(promise) : promise);
                }));
            }
        };

        selects.on("click", (_, d) => toggleButton(d)
            .catch(error => console.error(error))
        );
        selects.append("span")
            .text(d => this.locale.message("search-advanced-years", d.id, d.id));

        const toggle = heading.append("div")
            .classed("column is-narrow is-clickable", true)
            .on("click", () => toggleAdvanced())
            .text("\u25b6");

        const years = yearBlock.append("div")
            .classed("checkboxes", true)
            .selectAll("label")
            .data(values)
            .join("label")
            .classed("checkbox", true);
        years.append("input")
            .attr("type", "checkbox")
            .attr("name", "search-advanced-years")
            .property("checked", d => d === this.data.year || this.state.selectedYearSearch.has(d) ? true : null)
            .on("change", async (ev, d) => {
                await toggleButton(custom);
                if (ev.target.checked) {
                    await this.createSearch(d);
                }
                await performSearch();
            });
        years.append("span")
            .text(d => d);

        let selectedButton = selects.filter(d => d.select &&
            d.select.size === this.state.selectedYearSearch.size &&
            d.select.isSupersetOf(this.state.selectedYearSearch)
        );
        if (selectedButton.empty()) {
            selectedButton = selects.filter(d => d.id === (
                this.state.selectedYearSearch.size ? "custom" : "current"
            ));
        }
        toggleButton(selectedButton.datum())
            .catch(error => console.log(error));

        return [
            () => years.selectAll("input:checked").data(),
            toggleAdvanced
        ];
    }

    open(closeCallback = null) {
        super.open(closeCallback);
        const input = d3.select("#search input.input").node();
        input.focus();
        input.select();
    }

    async performSearch(results, text, searchOptions, handleClick, years = null) {
        if (years === null) {
            years = [this.data.year];
        }
        this.state.selectedYearSearch = new Set(years);
        const docs = [];
        const yearData = Object.fromEntries(
            await Promise.all(years.map(async (year) => [year, await this.fetch(year)]))
        );
        for (const year of years) {
            if (!this.state.yearSearch[year]) {
                continue;
            }
            const data = yearData[year];
            docs.push(...this.state.yearSearch[year].search(text, {
                ...searchOptions,
                filter: (r) => {
                    if (searchOptions.filter && !searchOptions.filter(r)) {
                        return false;
                    }
                    if (year === this.data.year || !Number.isInteger(r.id)) {
                        return true;
                    }
                    return years.every(y => y <= year || !data.tracks[r.id][y]);
                }
            }).map(doc => [year, doc]));
        }
        this.fillSearchResults(results, text, docs, handleClick, yearData);
    }

    fillSearchResults(results, text, docs, handleClick, yearData) {
        const searchColumns = ["position", "artist", "title"];
        if (Object.keys(yearData).length > 1) {
            const weight = ([y, r]) => -(r.score - (this.data.year - y) / (this.data.year - this.data.first_year + 1));
            docs.sort((a, b) => weight(a) - weight(b));
            searchColumns.push("year");
        }
        results.select("thead tr")
            .selectAll("th")
            .data(docs.length ? searchColumns : [], c => c)
            .join("th")
            .text(c => this.locale.message("columns", c, this.data.fields[c].column));
        results.select("tbody")
            .selectAll("tr")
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
                    return this.state.locale.formatYear(new Date(y, 0));
                }
                const data = yearData[y];
                return Number.isInteger(d) ?
                    data.getField(searchColumns[i], d) :
                    this.artistFields[searchColumns[i]](data, d);
            });
    };
}
