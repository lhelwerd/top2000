import * as d3 from "d3";
import { Tab } from "./index.js";
import changelog from "../../CHANGELOG.md";
import "./changelog.scss";

export default class Changelog extends Tab {
    constructor({ locale }) {
        super();
        this.locale = locale;
    }

    create() {
        const section = d3.select("#container").append("div")
            .attr("id", "tags")
            .classed("container is-overlay is-overflow-x-auto is-hidden", true)
            .append("div")
            .classed("content section", true)
            .html(changelog);
        section.selectAll("h2 time")
            .text((_, i, nodes) => this.locale.formatDate(new Date(nodes[i].textContent)));
    }
}
