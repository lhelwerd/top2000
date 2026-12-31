import * as d3 from "d3";
import { toggleInfoCell } from "../info.js";
import "./index.scss";

const ANCHOR_SELECTOR = /^#[a-z][-a-z0-9_:.]*$/;

export class Tab {
    create() {
        throw new Error("Must be implemented by subclass");
    }
}

export default class Tabs {
    constructor(state, format, scroll, tabs, modals) {
        this.state = state;
        this.locale = this.state.locale;
        this.data = this.state.data;

        this.format = format;
        this.scroll = scroll;

        this.tabContainers = tabs;
        this.modals = modals;

        this.tabs = new Map();

        this.container = d3.select("#container");
        this.head = d3.select("#head");
        this.list = d3.select("#tabs-list");
    }

    fixAnchorScroll(content, selector) {
        const element = this.checkAnchorScroll(content, selector);
        if (element) {
            element.node().scrollIntoView({
                behavior: "instant", block: "start", inline: "nearest"
            });
        }
        return element;
    }

    checkAnchorScroll(content, selector) {
        if (ANCHOR_SELECTOR.test(selector)) {
            try {
                const element = content.select(selector);
                if (!element.empty()) {
                    return element;
                }
            }
            catch {
                return null;
            }
        }
        return null;
    }

    fixContentScroll(content, selector = "") {
        if (!this.fixAnchorScroll(content, `#${selector}`)) {
            content.node().scrollIntoView({
                behavior: "instant", block: "start", inline: "nearest"
            });
        }
    }

    updateVisible(content, d) {
        const tab = this.tabs.get(d);
        const hash = document.location.hash;
        const found = this.format.extractHash(hash);
        const active = found.tab === d;
        if (active && tab.activate) {
            tab.activate(d, found);
            return;
        }
        const scroll = tab.scroll || (() => this.fixContentScroll(content, found.original));
        if (active && !tab.activate) {
            scroll(d, found);
        }
        else {
            this.fixAnchorScroll(this.container.select(tab.container), hash);
        }
    }

    checkActive(content, d, found, hash) {
        if (found.tab) {
            return found.tab === d;
        }
        return ANCHOR_SELECTOR.test(hash) ? // Element ID
            !!this.checkAnchorScroll(content, hash) :
            d === this.data.year; // Fallback: current year list
    }

    setActive() {
        const hash = document.location.hash;
        const tab = this.list.selectAll("li");
        const found = this.format.extractHash(hash);
        const activeTab = this.tabs.get(found.tab);
        tab.select(".icon")
            .text(d => this.tabs.get(d).icon(d));
        tab.attr("class", d => d === found.tab ? "" : this.tabs.get(d).classed)
            .classed("is-active", d => {
                const tab = this.tabs.get(d);
                const content = this.container.select(tab.container);
                const active = this.checkActive(content, d, found, hash);
                if (!active &&
                    (activeTab?.activate || (activeTab?.year && tab.year))
                ) {
                    return active;
                }
                if (content.empty()) {
                    return active;
                }
                if (!active && tab.activate) {
                    content.classed("is-active", false);
                }
                content.classed("is-hidden", !active);
                return active;
            });
    }

    create() {
        this.container = d3.select("#container");
        this.head = d3.select("#head");
        this.list = this.head.append("div")
            .attr("id", "tabs")
            .classed("column is-narrow-tablet-only is-narrow-fullhd", true)
            .append("div")
            .classed("tabs is-boxed", true)
            .append("ul")
            .attr("id", "tabs-list");

        this.scroll.create();
        this.scroll.updatePagination();

        for (const tab of Object.values(this.tabContainers)) {
            tab.create();
        }
        for (const modal of Object.values(this.modals)) {
            modal.createModal();
        }
    }

    selectYearIcon(year) {
        const latestYear = this.data.latest_year || this.data.year;
        if (year === latestYear) {
            return String.fromCodePoint(0x1f534);
        }
        if (year === this.data.year) {
            return String.fromCodePoint(0x1f535);
        }
        return String.fromCodePoint(year < this.data.year ? 0x1f519 : 0x1f51c);
    }

    getYearTitle(year) {
        const latestYear = this.data.latest_year || this.data.year;
        if (year === latestYear) {
            return "year-latest";
        }
        if (year === this.data.year) {
            return "year-current";
        }
        return year < this.data.year ? "year-previous" : "year-next";
    }

    updateActive(scroll = true) {
        this.setActive();
        const activeItem = this.list.select("li.is-active");
        if (activeItem.empty()) {
            return;
        }
        const active = activeItem.datum();
        const activeTab = this.tabs.get(active);
        const content = this.container.select(activeTab.container);
        if (scroll) {
            activeItem.node().scrollIntoView({
                behavior: "instant",
                container: "nearest",
                inline: "center",
            });
            this.updateVisible(content, active);
        }
        if (activeTab.activate) {
            return;
        }
        this.list.selectAll("a")
            .attr("href", d => this.format.tabUrl(d, this.tabs.get(d),
                { original: active }
            ));
    }

    updateHistoryState(state, url = undefined) {
        this.state.history = state;
        globalThis.history.pushState(state, "", url);
    }

    closeActive(d, state = {}, url = undefined) {
        this.updateHistoryState(state, url);
        if (this.state.history.modalClosed === d) {
            this.updateActive(true);
        }
        else {
            const found = this.format.extractHash(document.location.hash);
            const original = found.original ?? (found.year || this.data.year);
            const tab = this.tabs.get(original);
            this.updateHistoryState(this.state.history,
                this.format.tabUrl(original, tab,
                    `${original}` === found.extra ? {} : { extra: found.extra }
                )
            );
            const container = tab?.container;
            this.updateActive(container &&
                this.container.select(container).classed("is-hidden")
            );
        }
    }

    enable(load, fetch) {
        const latestYear = this.data.latest_year || this.data.year;
        const years = this.data.old_data_available ?
            [...new Array(latestYear - this.data.first_year + 1).keys()] :
            [latestYear - this.data.first_year];
        const loadYear = async (d, found) => {
            const data = await fetch(d);
            if (data.year !== this.data.year) {
                const tabs = await load(data);
                tabs.enable(load, fetch);
            }
            const posNode = this.scroll.scrollPage(Number(found.extra) || null);
            if (globalThis.history.state?.expandInfoCell) {
                this.updateHistoryState({});
                toggleInfoCell(
                    {
                        format: this.format,
                        state: this.state,
                        scroll: this.scroll,
                        search: this.modals.search
                    },
                    posNode, null, false
                );
            }
        };

        const getYearKey = (year) => {
            if (year === latestYear) {
                return 'L';
            }
            if (year === this.data.year) {
                return 'J';
            }
            if (year === this.data.year - 1) {
                return 'H';
            }
            else if (year === this.data.year + 1) {
                return 'K';
            }
            return null;
        };

        for (const index of years) {
            const year = this.data.first_year + index;
            this.tabs.set(year, {
                icon: d => this.selectYearIcon(d),
                text: `${year}`,
                title: this.locale.message("tabs-title", this.getYearTitle(year), null),
                container: ".main",
                year: true,
                scroll: loadYear,
                classed: year !== latestYear && (year < this.data.year - 1 || year > this.data.year + 1) ?
                    "is-hidden" : "",
                key: getYearKey(year)
            });
        }

        this.tabs.set("charts", {
            icon: () => String.fromCodePoint(0x1f4ca),
            text: "Charts",
            container: "#charts",
            scroll: (d, found) => {
                if (found.year && found.year !== this.data.year) {
                    void loadYear(found.year, found);
                    return;
                }
                const charts = this.tabContainers.charts;
                const content = charts.select(found.original ?? found.extra ?? charts.sources[0].id);
                this.fixContentScroll(content);
            },
            key: 'C'
        });
        this.tabs.set("info", {
            icon: () => "\u2139\ufe0f",
            text: "Info",
            container: "#info",
            key: 'I'
        });
        this.tabs.set("changelog", {
            icon: () => String.fromCodePoint(0x1f4c3),
            text: "",
            container: "#tags",
            classed: "is-hidden",
        });
        this.tabs.set("search", {
            icon: () => String.fromCodePoint(0x1f50e),
            text: "",
            container: "#search",
            activate: (d) => this.modals.search.open(
                (state, url) => this.closeActive(d, state, url)
            ),
            key: 'F'
        });
        this.tabs.set("upload", {
            icon: () => String.fromCodePoint(0x1f4e4),
            text: "",
            container: "#upload",
            activate: (d, found) => {
                if (!found.year && found.original && found.extra) {
                    this.modals.upload.loadHash(`${found.original}/${found.extra}`)
                        .catch(error => {
                            console.error(error);
                            this.updateHistoryState({},
                                this.format.tabUrl(d, this.tabs.get(d))
                            );
                            this.modals.upload.open(
                                (state, url) => this.closeActive(d, state, url)
                            );
                        });
                }
                else {
                    this.modals.upload.open(
                        (state, url) => this.closeActive(d, state, url)
                    );
                }
            },
            key: 'U'
        });
        this.tabs.set("theme", {
            icon: () => this.state.theme === "dark" ? "\u2600\ufe0f" :
                String.fromCodePoint(0x1f319),
            text: "",
            title: this.locale.message("tabs-title",
                this.state.theme === "light" ? "theme-dark" : "theme-light"
            ),
            container: "#container",
            activate: (d) => {
                this.state.theme = this.state.theme === "light" ? "dark" : "light";
                d3.select("html").attr("data-theme", this.state.theme);
                this.closeActive(d);
            },
            key: 'M'
        });
        this.tabs.set("language", {
            icon: () => this.locale.code === "nl" ?
                `${String.fromCodePoint(0x1f1f3)}${String.fromCodePoint(0x1f1f1)}` :
                `${String.fromCodePoint(0x1f1ec)}${String.fromCodePoint(0x1f1e7)}`,
            text: "",
            title: this.locale.message("tabs-title",
                this.locale.code === "nl" ? "language-en" : "language-nl"
            ),
            container: "#container",
            activate: (d) => {
                this.locale.code = this.locale.code === "nl" ? "en" : "nl";
                d3.select("html").attr("lang", this.locale.code);
                this.closeActive(d);
                load(this.data).then(tabs => tabs.enable(load, fetch));
            },
            key: 'E'
        });

        const items = this.list.selectAll("li")
            .data(this.tabs.keys())
            .join("li");
        const tabLinks = items.append("a")
            .attr("href", d => this.format.tabUrl(d, this.tabs.get(d)))
            .attr("accesskey", d => this.tabs.get(d).key)
            .each((d, i, nodes) => {
                const title = this.tabs.get(d).title ||
                    this.locale.message("tabs-title", d,
                        this.tabs.get(d).text || null
                    );
                this.format.controlLabel(d3.select(nodes[i]), title);
            });
        tabLinks.append("span")
            .classed("icon", true)
            .text(d => this.tabs.get(d).icon(d));
        tabLinks.append("span")
            .classed("is-hidden-tablet-only is-hidden-fullhd-only", true)
            .text(d => `\u00a0${this.getTabText(d)}`);

        this.updateActive();
        d3.select(globalThis)
            .on("load", () => this.updateActive())
            .on("hashchange", () => {
                globalThis.history.replaceState(this.state.history, "");
                this.updateActive();
            });
    }

    getTabText(d) {
        const text = this.tabs.get(d).text;
        if (text === "") {
            return "";
        }
        return this.locale.message("tabs-text", d, text);
    }
}
