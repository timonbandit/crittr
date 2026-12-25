import http from 'node:http';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import Ast from '../../lib/classes/Ast.class.js';
import Crittr from '../../lib/classes/Crittr.class.js';
import { parseCss, stringifyCss } from '../../lib/helper/cssAstAdapter.js';

/** Sends css through the rule map, the way Crittr merges the results of its urls. */
const roundTrip = (...sources) => {
    let ruleMap = new Map();
    for (const css of sources) {
        ruleMap = Ast.generateRuleMap(parseCss(css), ruleMap);
    }
    return stringifyCss(Ast.getAstOfRuleMap(ruleMap)).replace(/\s+/g, ' ');
};

const PAGE = `
    <!DOCTYPE html>
    <html>
    <head>
        <style>
            html { color: black; }
            .table th, html { font-size: 14px; }
            .empty { color: not-a-color; }
            html { font-size: 10px; }
            .last { color: blue; }
        </style>
    </head>
    <body>
        <table class="table"><tr><th class="empty">1</th></tr></table>
        <div class="last">2</div>
    </body>
    </html>
`;

describe('Rule order', () => {
    describe('rule map', () => {
        test('continues after a rule without declarations', () => {
            expect(roundTrip('.a { color: red; } .empty {} .b { color: blue; }')).toBe('.a { color: red } .b { color: blue }');
        });

        test('continues after an empty rule inside a media query', () => {
            expect(roundTrip('@media print { .empty {} .a { color: red; } } .b { color: blue; }')).toBe(
                '@media print { .a { color: red } } .b { color: blue }',
            );
        });

        test('keeps rules with the same selector in source order', () => {
            expect(roundTrip('.a { color: red; } .a, .b { color: blue; } .a { color: green; }')).toBe(
                '.a { color: red } .a, .b { color: blue } .a { color: green }',
            );
        });

        test('keeps the last of two identical rules', () => {
            expect(roundTrip('.a { color: red; } .a { color: blue; } .a { color: red; }')).toBe('.a { color: blue } .a { color: red }');
        });

        test('keeps media queries in source order', () => {
            expect(roundTrip('@media print { .a { color: red; } } .a { color: blue; } @media print { .a { color: green; } }')).toBe(
                '@media print { .a { color: red } } .a { color: blue } @media print { .a { color: green } }',
            );
        });

        test('merges several results into source order', () => {
            const css = '.a { color: red; } .b { color: blue; } .c { color: green; }';
            const without = selector => {
                const ast = parseCss(css);
                ast.stylesheet.rules = ast.stylesheet.rules.filter(rule => !rule.selectors.includes(selector));
                return ast;
            };
            const ruleMap = Ast.generateRuleMap(without('.a'), Ast.generateRuleMap(without('.b')));

            expect(Ast.getAstOfRuleMap(ruleMap).stylesheet.rules.map(rule => rule.selectors[0])).toEqual(['.a', '.b', '.c']);
        });
    });

    describe('extraction', () => {
        let server;
        let critical;

        beforeAll(async () => {
            server = http.createServer((_req, res) => {
                res.writeHead(200, { 'Content-Type': 'text/html' });
                res.end(PAGE);
            });
            await new Promise(resolve => {
                server.listen(0, '127.0.0.1', resolve);
            });
            ({ critical } = await new Crittr({ urls: [`http://127.0.0.1:${server.address().port}/`] }).run());
        });

        afterAll(async () => {
            await new Promise(resolve => server.close(resolve));
        });

        test('the last font-size of html wins', () => {
            const fontSizes = parseCss(critical)
                .stylesheet.rules.filter(rule => rule.selectors.includes('html'))
                .flatMap(rule => rule.declarations)
                .filter(declaration => declaration.property === 'font-size')
                .map(declaration => declaration.value);

            expect(fontSizes.at(-1)).toBe('10px');
        });

        test('keeps the rules after an empty rule', () => {
            expect(critical).toContain('.last');
        });
    });
});
