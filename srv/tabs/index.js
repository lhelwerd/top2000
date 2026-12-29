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

    fixStickyScroll(element = null) {
        if (!element?.empty()) {
            const stickyHeight = this.head.node().scrollHeight +
                this.container.select("table.main > thead").node().scrollHeight;
            document.documentElement.scrollBy(0, -stickyHeight);
            return true;
        }
        return false;
    }

    fixAnchorScroll(content, selector) {
        if (ANCHOR_SELECTOR.test(selector)) {
            try {
                const element = content.select(selector);
                if (!element.empty()) {
                    element.node().scrollIntoView(true);
                    this.fixStickyScroll();
                    return element;
                }
            }
            catch {
                return false;
            }
        }
        return false;
    }

    fixContentScroll(content, selector = "") {
        if (!this.fixAnchorScroll(content, `#${selector}`)) {
            content.node().scrollIntoView(true);
            this.fixStickyScroll();
        }
    }

    updateVisible(content, d, hash) {
        const tab = this.tabs.get(d);
        const active = hash.startsWith(`#/${d}`);
        if (active && tab.activate) {
            tab.activate(d, hash);
            return;
        }
        const scroll = tab.scroll || (() => this.fixContentScroll(content, hash.slice(`#/${d}/`.length)));
        if (active && !tab.activate) {
            scroll(d, hash);
        }
    }

    checkActive(content, d, hash) {
        if (hash.startsWith("#/")) { // Tab datum
            return hash.startsWith(`#/${d}`);
        }
        return ANCHOR_SELECTOR.test(hash) ? // Element ID
            this.fixAnchorScroll(content, hash) :
            d === this.data.year; // Fallback: current year list
    }

    setActive() {
        const hash = document.location.hash;
        const tab = this.list.selectAll("li");
        const found = /^#\/(?:(?<year>\d{4})|(?<tab>\w+))(?:\/(?<active>\w+))?/.exec(hash);
        const activeId = found?.groups?.tab ?? Number(found?.groups?.year);
        const activeTab = found ? this.tabs.get(activeId) : null;
        tab.select(".icon")
            .text(d => this.tabs.get(d).icon(d));
        tab.attr("class",
            d => d === activeId || d === found?.groups?.active ? "" :
                this.tabs.get(d).classed
        )
            .classed("is-active", d => {
                const tab = this.tabs.get(d);
                const content = this.container.select(tab.container);
                const active = this.checkActive(content, d, hash);
                if (!active && found && (activeTab?.activate ||
                    (activeTab?.year && tab.year)
                )) {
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
            this.updateVisible(content, active, document.location.hash);
        }
        if (activeTab.activate) {
            return;
        }
        const activeYear = activeTab.year ? "" : `/${this.data.year}`;
        this.list.selectAll("a")
            .attr("href", d => {
                const tab = this.tabs.get(d);
                if (d === active || tab.year) {
                    return `#/${d}`;
                }
                if (!tab.activate) {
                    return `#/${d}${activeYear}`;
                }
                return `#/${d}/${active}${activeYear}`;
            });
    }

    closeActive(d) {
        const extraHash = document.location.hash.startsWith(`#/${d}/`) ?
            document.location.hash.slice(`#/${d}`.length) : `/${this.data.year}`;
        if (globalThis.history.state?.modalClosed === d) {
            this.updateActive(true);
        }
        else {
            globalThis.history.pushState({}, "", `#${extraHash}`);
            const container = this.tabs.get(extraHash.split("/")?.[1])?.container;
            this.updateActive(container && this.container.select(container).classed("is-hidden"));
        }
    }

    enable(load, fetch) {
        const latestYear = this.data.latest_year || this.data.year;
        const years = this.data.old_data_available ?
            [...new Array(latestYear - this.data.first_year + 1).keys()] :
            [latestYear - this.data.first_year];
        const loadYear = async (d, hash) => {
            const data = await fetch(d);
            if (data.year !== this.data.year) {
                const tabs = await load(data);
                tabs.enable(load, fetch);
            }
            const posNode = this.scroll.scrollYearHash(d, hash);
            if (globalThis.history.state?.expandInfoCell) {
                toggleInfoCell(
                    {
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
            scroll: (d, hash) => {
                let chart = "";
                const hashPrefix = `#/${d}/`;
                if (hash.startsWith(`${hashPrefix}${this.data.year}`)) {
                    chart = hash.slice(`${hashPrefix}${this.data.year}/`.length);
                }
                else if (/^#\/charts\/\d{4}(?:\/|$)/.test(hash)) {
                    void loadYear(Number(hash.substr(hashPrefix.length, 4)), hash);
                    return;
                }
                else if (hash.startsWith(hashPrefix)) {
                    chart = hash.slice(hashPrefix.length);
                }
                const charts = this.tabContainers.charts;
                const content = charts.select(chart || charts.sources[0].id);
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
            activate: (d) => this.modals.search.open(() => this.closeActive(d)),
            key: 'F'
        });
        this.tabs.set("upload", {
            icon: () => String.fromCodePoint(0x1f4e4),
            text: "",
            container: "#upload",
            activate: (d, hash) => {
                const hashPrefix = `#/${d}/`;
                const yearPrefix = `${hashPrefix}${this.data.year}`;
                if (hash.startsWith(hashPrefix) &&
                    !hash.startsWith(yearPrefix) &&
                    !/^#\/upload\/\w+\/\d{4}(?:\/|$)/.test(hash)
                ) {
                    this.modals.upload.loadHash(hash.slice(hashPrefix.length))
                        .catch(error => {
                            console.error(error);
                            globalThis.history.pushState({}, "", yearPrefix);
                            this.modals.upload.open(() => this.closeActive(d));
                        });
                }
                else {
                    this.modals.upload.open(() => this.closeActive(d));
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
            .attr("href", d => `#/${d}`)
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
            .on("hashchange", () => this.updateActive());
    }

    getTabText(d) {
        const text = this.tabs.get(d).text;
        if (text === "") {
            return "";
        }
        return this.locale.message("tabs-text", d, text);
    }
}
