import "./style.scss";
import * as d3 from "d3";
import currentData from "../output-sorted.json" with { type: "json" };

import Data from "./data.js";
import Format from "./format.js";
import Locale from "./locale.js";
import Scroll from "./scroll.js";
import Search from "./modal/search.js";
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
    yearData: {},
    data: defaultData,
    locale: locale,
};
state.yearData[defaultData.year] = defaultData;

theme.addEventListener('change', event => {
    state.theme = event.matches ? "light" : "dark";
    // Toggle the actual theme via tab
    document.location.hash = "#/theme";
});

try {
    const rawData = globalThis.localStorage.getItem("data");
    if (rawData !== null) {
        for (const [year, data] of Object.entries(JSON.parse(rawData))) {
            state.yearData[year] = new Data(data, locale, "upload");
        }
    }
}
catch (error) {
    console.error(error);
}

const format = new Format(state);

const load = (data = defaultData) => {
    state.data = data;
    d3.select("#container").remove();
    d3.select("body")
        .append("div")
        .attr("id", "container")
        .append("div")
        .attr("id", "head-container")
        .append("div")
        .attr("id", "head")
        .classed("columns is-multiline is-gapless is-centered", true);

    const scroll = new Scroll(state, format);
    const search = new Search(state, scroll, fetch);

    const charts = new Charts(state, format);
    const info = new Info(state);
    const changelog = new Changelog(state);
    const table = new Table(state, search, scroll);

    const tabs = new Tabs(state, search, scroll, charts);

    tabs.create();
    scroll.create();

    scroll.updatePagination();
    table.create();
    charts.create();
    info.create();
    changelog.create();

    search.createModal();

    return tabs;
};

const fetch = async (year) => {
    if (year === state.data.year) {
        return state.data;
    }
    if (state.yearData[year]) {
        return state.yearData[year];
    }
    if (year === state.data.latest_year) {
        return defaultData;
    }
    const data = await import(
        /* webpackInclude: /output-\d\d\d\d\.json$/ */
        `@output/output-${year}.json`
    );
    state.yearData[year] = new Data(data.default, locale);
    return state.yearData[year];
}

load(state.yearData[defaultData.year] || defaultData).enable(load, fetch);
