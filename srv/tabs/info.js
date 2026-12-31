import * as d3 from "d3";
import { Tab } from "./index.js";
import packageInfo from "../../package.json" with { type: "json" };
import doc from "../../doc/app.nl.md";
import "./info.scss";

export default class Info extends Tab {
    constructor({ locale, data }, format) {
        super();
        this.locale = locale;
        this.data = data;
        this.format = format;
    }

    create() {
        const info = d3.select("#container").append("div")
            .attr("id", "info")
            .classed("container is-overlay is-overflow-x-auto is-hidden", true);
        info.append("div")
            .attr("id", "doc")
            .classed("content section", true)
            .html(doc);

        const menu = info.select(".menu");
        menu.append("p")
            .classed("menu-label", true)
            .append("a")
            .attr("href", "#credits")
            .text(this.locale.message("info", "credits"))
        const menuList = menu.append("ul")
            .classed("menu-list", true);
        menuList.append("li")
            .append("a")
            .attr("href", "#data")
            .text(this.locale.message("info", "credits-data"));
        menuList.append("li")
            .append("a")
            .attr("href", "#code")
            .text(this.locale.message("info", "credits-code"));

        const credits = info.append("div")
            .attr("id", "credits")
            .classed("section", true);
        credits.append("h1")
            .classed("title is-3", true)
            .text(this.locale.message("info", "credits"));

        const dataSources = credits.append("section")
            .attr("id", "data")
            .classed("section", true);
        dataSources.append("h2")
            .classed("title is-4", true)
            .text(`${String.fromCodePoint(0x1f4c4)} ${this.locale.message("info", "credits-data")}`);
        const isPublicLicense = (spdx) => /^(?!LicenseRef-)[A-Za-z0-9.-]+$/.test(spdx);
        dataSources.append("div")
            .classed("box", true)
            .selectAll("div")
            .data(this.data.getCredits())
            .join("div")
            .classed("level", true)
            .append("div")
            .classed("level-left", true)
            .selectAll("p")
            .data(c => [
                {
                    id: "publisher",
                    icon: String.fromCodePoint(0x1f3e2),
                    text: c.publisher,
                    url: new URL(c.url).origin
                },
                {
                    id: "page",
                    icon: String.fromCodePoint(0x1f4dc),
                    text: c.name,
                    url: c.url
                },
                {
                    id: "terms",
                    icon: String.fromCodePoint(0x1f516),
                    text: this.locale.message("info", "credits-data-terms"),
                    url: c.terms
                },
                {
                    id: "license",
                    icon: `\u2696\ufe0f`,
                    text: isPublicLicense(c.license) ? c.license :
                        this.locale.message("info", "credits-data-proprietary"),
                    url: isPublicLicense(c.license) ?
                        `https://spdx.org/licenses/${c.license}.html` :
                        c.terms,
                }
            ])
            .join(enter => {
                const item = enter.append("p")
                    .classed("level-item has-text-centered", true)
                    .append("a")
                    .attr("href", d => d.url)
                    .attr("title", d => this.locale.message("info-data-titles", d.id, null));
                item.append("p")
                    .text(d => d.icon);
                item.append("p")
                    .text(d => d.text);
            });

        const code = credits.append("div")
            .attr("id", "code")
            .classed("section", true);
        code.append("h2")
            .classed("title is-4", true)
            .text(`${String.fromCodePoint(0x1f4bb)} ${this.locale.message("info", "credits-code")}`);
        code.append("div")
            .classed("box", true)
            .append("div")
            .classed("level", true)
            .append("div")
            .classed("level-left", true)
            .selectAll("p")
            .data([
                {
                    id: "description",
                    icon: `${String.fromCodePoint(0x1f5a5)}\ufe0f`,
                    text: packageInfo.description,
                    url: this.data.web_url || "#"
                },
                {
                    id: "version",
                    icon: `${String.fromCodePoint(0x1f3f7)}\ufe0f`,
                    text: packageInfo.version,
                    url: this.format.tabUrl("changelog", {}, {
                        extra: `v${packageInfo.version.replaceAll(".", "-")}`
                    })
                },
                {
                    id: "author",
                    icon: `${String.fromCodePoint(0x1f9d1)}\u200d${String.fromCodePoint(0x1f4bb)}`,
                    text: (typeof packageInfo.author === "string" ?
                        packageInfo.author : packageInfo.author.name
                    ).split(" <", 1)[0],
                    url: typeof packageInfo.author === "string" ?
                        new URL(".", packageInfo.homepage) : packageInfo.author.url
                },
                {
                    id: "homepage",
                    icon: String.fromCodePoint(0x1f47e),
                    text: "GitHub",
                    url: packageInfo.homepage
                },
                {
                    id: "bugs",
                    icon: String.fromCodePoint(0x1fab2),
                    text: this.locale.message("info", "credits-code-bugs"),
                    url: packageInfo.bugs.url
                },
                {
                    id: "license",
                    icon: `\u2696\ufe0f`,
                    text: packageInfo.license,
                    url: new URL("#license", packageInfo.homepage)
                }
            ])
            .join(enter => {
                const item = enter.append("p")
                    .classed("level-item has-text-centered", true)
                    .append("a")
                    .attr("href", d => d.url)
                    .attr("title", d => this.locale.message("info-code-titles", d.id, null));
                item.append("p")
                    .text(d => d.icon);
                item.append("p")
                    .text(d => d.text);
            });
    }
}
