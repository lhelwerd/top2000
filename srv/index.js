import "./index.scss";
import * as d3 from "d3";
import currentData from "../output-sorted.json" with { type: "json" };

import Data from "./data.js";
import Format from "./format.js";
import Locale from "./locale.js";
import Scroll from "./scroll.js";
import Search from "./modal/search.js";
import Upload from "./modal/upload.js";
import Tabs from "./tabs/index.js";
import Charts from "./tabs/charts.js";
import Info from "./tabs/info.js";
import Changelog from "./tabs/changelog.js";
import Table from "./tabs/table.js";

const locale = new Locale();
d3.select("html").attr("lang", locale.code);

const theme = globalThis.matchMedia('(prefers-color-scheme: dark)');
const defaultData = new Data(currentData, locale, "default");
const state = {
    autoscroll: true,
    theme: theme.matches ? "dark" : "light",
    yearSearch: {},
    selectedYearSearch: new Set(),
    yearData: {},
    uploadData: {},
    history: {},
    data: defaultData,
    locale: locale,
};
state.yearData[defaultData.year] = defaultData;

const format = new Format(state);

theme.addEventListener('change', event => {
    state.theme = event.matches ? "light" : "dark";
    // Toggle the actual theme via tab
    document.location.hash = format.tabUrl("theme");
});

const load = async (data = defaultData) => {
    state.data = data;
    d3.select("#container").remove();
    const head = d3.select("body")
        .append("div")
        .attr("id", "container")
        .append("div")
        .attr("id", "head-container")
        .append("div")
        .attr("id", "head")
        .classed("columns is-multiline is-gapless is-centered is-mobile", true);

    const setOffset = (node) => document.documentElement.style.setProperty("--head-container-height", `${node.getBoundingClientRect().height}px`);
    setOffset(head.node());
    new ResizeObserver(entries => setOffset(entries[0].target)).observe(head.node());

    const upload = new Upload(state, format, load, fetch);

    await upload.loadState();

    const scroll = new Scroll(state, format);
    const search = new Search(state, format, scroll, fetch);

    void search.createSearch(state.data.year);

    const charts = new Charts(state, format);
    const info = new Info(state, format);
    const changelog = new Changelog(state);
    const table = new Table(state, format, search, scroll);

    const tabs = new Tabs(state, format, scroll,
        { table, charts, info, changelog },
        { search, upload }
    );

    tabs.create();

    return tabs;
};

const fetch = async (year) => {
    if (state.yearData[year]) {
        return state.yearData[year];
    }
    if (year === state.data.latest_year) {
        state.yearData[year] = defaultData;
        return defaultData;
    }
    const data = await import(
        /* webpackInclude: /output-\d\d\d\d\.json$/ */
        `@output/output-${year}.json`
    );
    state.yearData[year] = new Data(data.default, locale);
    return state.yearData[year];
}

const tabs = await load(state.yearData[defaultData.year] || defaultData);
tabs.enable(load, fetch);
