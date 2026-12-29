import crypto from 'crypto';
import favicons from 'favicons';
import fs from 'fs/promises';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { WebpackManifestPlugin } from 'webpack-manifest-plugin';

const outputPublicPath = process.env.OUTPUT_PUBLIC_PATH || '';
const development = process.env.NODE_ENV === 'development';
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const anchors = new Map();
const resourceAnchors = new Map();
const headers = [];
const escapeReplacements = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

const ensureFavicons = async (logoFile, outputPath, config) => {
    const logo = await fs.readFile(logoFile);
    const hash = crypto.createHash('sha256')
        .update(logo)
        .update(JSON.stringify(config))
        .digest('hex');

    await fs.mkdir(outputPath, { recursive: true });
    const hashFile = join(outputPath, 'logo.hash');
    const resultFile = join(outputPath, 'favicons.json');
    const oldHash = await fs.readFile(hashFile, 'utf8')
        .catch(() => null);
    if (hash === oldHash) {
        try {
            const contents = await fs.readFile(resultFile, { encoding: 'utf8' });
            return JSON.parse(contents);
        } catch (err) {
            console.error(err.message);
        }
    }

    const result = await favicons(logo, config);

    await Promise.all([
        ...result.images.map((image) => fs.writeFile(join(outputPath, image.name), image.contents)),
        ...result.files.map((file) => fs.writeFile(join(outputPath, file.name), file.contents)),
        fs.writeFile(hashFile, hash),
        fs.writeFile(resultFile, JSON.stringify(result))
    ]);
    return result;
};

const config = {
    cache: {
        buildDependencies: {
            config: [__filename]
        },
        type: 'filesystem'
    },
    devServer: {
        static: './dist',
        headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, PATCH, OPTIONS",
            "Access-Control-Allow-Headers": "X-Requested-With, Content-Type, Authorization"
        },
        allowedOrigins: "all"
    },
    devtool: development ? 'eval-source-map' : false,
    entry: {
        index: './srv/index.js'
    },
    experiments: {
        asyncFunction: true,
        css: true,
        html: true,
        topLevelAwait: true
    },
    mode: development ? 'development' : 'production',
    module: {
        rules: [
            {
                type: 'json',
                test: /\.json$/i
            },
            {
                type: "html",
                test: /\.md$/i,
                use: ({ resource }) => [
                    {
                        loader: "markdown-loader",
                        options: {
                            hooks: {
                                preprocess(markdown) {
                                    resourceAnchors.get(resource)?.forEach(anchor => {
                                        const count = anchors.get(anchor);
                                        if (count === 1) {
                                            anchors.delete(anchor);
                                        }
                                        else {
                                            anchors.set(anchor, count - 1);
                                        }
                                    });
                                    resourceAnchors.set(resource, []);
                                    headers.length = 0;
                                    return markdown;
                                },
                                postprocess(html) {
                                    const { toc } = headers.reduce((accumulator, header) => {
                                        const item = `<a href="#${header.anchor}">${header.text}</a>`;
                                        const close = `${"</li></ul>".repeat(Math.max(0, accumulator.depth - header.depth))}`;
                                        if (header.depth === 1) {
                                            accumulator.toc += `${close}
                                                ${accumulator.depth > 1 ? "</ul>" : ""}
                                                <p class="menu-label">${item}</p>
                                                <ul class="menu-list">`;
                                        }
                                        else if (header.depth === accumulator.depth) {
                                            accumulator.toc += `</li>
                                                <li>${item}`;
                                        }
                                        else if (header.depth < accumulator.depth) {
                                            accumulator.toc += `${close}
                                                <li>${item}`;
                                        }
                                        else {
                                            accumulator.toc += `
                                                ${"<ul><li>".repeat(header.depth - accumulator.depth)}${item}`;
                                        }
                                        accumulator.depth = header.depth === 1 ? 2 : header.depth;
                                        return accumulator;
                                    }, { toc: "", depth: 1 });
                                    return html.replace('<h2 class="anchor-title"', `
                                        <aside class="menu box">
                                            ${toc}
                                        </aside>
                                        <h2 class="anchor-title"`
                                    );
                                }
                            },
                            extensions: {
                                renderers: {
                                    text({ tokens, text, escaped }) {
                                        if (tokens) {
                                            text = this.parser.parseInline(tokens);
                                        }
                                        else if (!escaped) {
                                            text = text.replace(/[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g, c => escapeReplacements[c]);
                                        }
                                        return text.replace(/GH-(\d+)/, '<a href="https://github.com/lhelwerd/top2000/issues/$1">#$1</a>');
                                    },
                                    heading({ tokens, raw, depth }) {
                                        let text = this.parser.parseInline(tokens);
                                        const found = text.match(/(?<version>.+)(?: - (?<date>[\d-]+)| - [^\d-]+)/);
                                        if (found) {
                                            text = found.groups.date ?
                                                `${found.groups.version} - <time>${found.groups.date}</time>` :
                                                found.groups.version;
                                        }
                                        let anchor = raw.toLowerCase()
                                            .replace(/(?: -|:) .*/, '')
                                            .replace(/[^\w]+/g, ' ')
                                            .trim()
                                            .replace(/ /g, '-');
                                        if (/^\d/.test(anchor)) {
                                            anchor = `v${anchor}`;
                                        }
                                        const localAnchors = resourceAnchors.get(resource);
                                        while (anchors.has(anchor)) {
                                            const count = anchors.get(anchor);
                                            anchors.set(anchor, count + 1);
                                            localAnchors.push(anchor);
                                            anchor = `${anchor}-${count}`;
                                        }
                                        anchors.set(anchor, 1);
                                        localAnchors.push(anchor);
                                        headers.push({
                                            depth,
                                            anchor,
                                            text: text.replace(/<[^>]+>/g, '')
                                        });
                                        return `
                                        <h${depth} class="anchor-title" id="${anchor}">
                                            <a class="anchor-link" href="#${anchor}">
                                                ${String.fromCodePoint(0x1f517)}
                                            </a>
                                            ${text}
                                        </h${depth}>`;
                                    }
                                }
                            }
                        }
                    }
                ],
                parser: {
                    as: "template"
                },
                generator: {
                    extract: false
                }
            },
            {
                type: "css/auto",
                test: /\.s[ac]ss$/i,
                use: [
                    // Compile Sass to CSS
                    {
                        loader: "sass-loader",
                        options: {
                            sassOptions: {
                                quietDeps: true
                            }
                        }
                    }
                ],
                parser: {
                    exportType: development ? "style" : "link"
                }
            }
        ]
    },
    optimization: {
        moduleIds: 'deterministic',
        runtimeChunk: 'single',
        splitChunks: {
            minChunks: 1,
            minSize: 20 * 1024,
            cacheGroups: {
                data: {
                    chunks: 'all',
                    filename: '[name].[contenthash].js',
                    name: 'data',
                    test: /output-sorted\.json/,
                    type: 'json'
                },
                vendor: {
                    chunks: 'all',
                    name: 'vendors',
                    test: /[\\/]node_modules[\\/]/
                }
            }
        }
    },
    output: {
        clean: !development,
        copy: [
            {
                from: "schema/*.json"
            }
        ],
        cssFilename: development ? '[name].css' : '[name].[contenthash].css',
        cssChunkFilename: development ? '[name].css' : '[name].[contenthash].css',
        filename: '[name].[contenthash].js',
        html: true,
        htmlFilename: '[name].html',
        path: resolve(__dirname, 'dist'),
        publicPath: outputPublicPath
    },
    performance: {
        maxAssetSize: 1024 * 1024,
        maxEntrypointSize: 1.75 * 1024 * 1024
    },
    plugins: [
        // Move meta charset declaration to the first element in head
        {
            apply(compiler) {
                compiler.hooks.thisCompilation.tap('CharsetFirstPlugin', (compilation) => {
                    const hooks = compiler.webpack.html.HtmlModulesPlugin.getCompilationHooks(compilation);
                    hooks.transformTags.tap('CharsetFirstPlugin', (tags) => {
                        const index = tags.findIndex((t) => t.tag === 'meta' && 'charset' in (t.attrs || {}));
                        if (index > 0) {
                            const [charsetTag] = tags.splice(index, 1);
                            tags.unshift(charsetTag);
                        }
                    });
                });
            },
        },
        new WebpackManifestPlugin({
            filter: (file) => file.name !== "index.html" &&
                !file.name.startsWith("schema/")
        })
    ],
    resolve: {
        alias: {
            "@output": resolve(__dirname)
        }
    },
    target: development ? 'web' : 'browserslist',
    watchOptions: {
        ignored: ['**/.git', '**/dist', '**/node_modules', '**/top2000/**/*.py']
    }
};
export default async () => {
    const outputPath = '.cache/favicons/';
    const result = await ensureFavicons('srv/logo.svg', outputPath, {
        appName: 'Top 2000',
        appDescription: 'NPO Radio 2 Top 2000 chart viewer',
        background: '#000000',
        path: '',
        src: 'srv/logo.svg',
        start_url: outputPublicPath,
        theme_color: '#002442',
        icons: {
            android: true,
            appleIcon: true,
            favicons: true,
            appleStartup: false,
            windows: false,
            yandex: false,
        }
    });
    config.output.html = {
        title: 'Top 2000',
        meta: {
            charset: "utf-8",
            "application-name": "Top 2000",
            "apple-mobile-web-app-capable": "yes",
            "apple-mobile-web-app-status-bar-style": "black-translucent",
            "apple-mobile-web-app-title": "Top 2000",
            "mobile-web-app-capable": "yes",
            "theme-color": "#002442",
            viewport: "width=device-width, initial-scale=1, shrink-to-fit=no",
        },
        manifest: join(outputPath, 'manifest.webmanifest'),
        favicon: {
            icon: [
                {
                    href: join(outputPath, 'favicon.ico'),
                },
                {
                    href: join(outputPath, 'favicon-16x16.png'),
                    sizes: '16x16',
                    type: 'image/png'
                },
                {
                    href: join(outputPath, 'favicon-32x32.png'),
                    sizes: '32x32',
                    type: 'image/png'
                },
                {
                    href: join(outputPath, 'favicon-48x48.png'),
                    sizes: '48x48',
                    type: 'image/png'
                },
            ],
            'apple-touch-icon': result.images
                .filter((image) => image.name.startsWith("apple-touch-icon-"))
                .map((image) => ({
                    href: join(outputPath, image.name),
                    sizes: /^apple-touch-icon-([^.]*)/.exec(image.name)[1]
                })),
        }
    };
    return config;
};
