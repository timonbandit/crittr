import hash from 'object-hash';
import type { AnyCssRule, CssMediaRule, CssStylesheet, RuleMap, RuleMapEntry } from '../types.js';
import Rule from './Rule.class.js';

// PRIVATE VARS
const REMOVEABLE_PROPS = ['position'] as const;

// PRIVATE FUNCTIONS
const cleanUnusedProperties = (obj: unknown): void => {
    if (obj === null || typeof obj !== 'object') {
        return;
    }

    const record = obj as Record<string, unknown>;
    for (const prop of Object.keys(record)) {
        if ((REMOVEABLE_PROPS as ReadonlyArray<string>).includes(prop)) {
            delete record[prop];
            continue;
        }

        const item = record[prop];
        if (Array.isArray(item) || (item !== null && typeof item === 'object')) {
            cleanUnusedProperties(item);
        }
    }
};

const toEntry = (rule: AnyCssRule): RuleMapEntry => {
    const position = typeof rule.position === 'number' ? rule.position : 0;
    cleanUnusedProperties(rule); // The hash must not depend on the position

    return { hash: hash.MD5(rule as object), rule, position };
};

const handleRule = (ruleObj: AnyCssRule, map: RuleMap): void => {
    // Ignore comments
    if (Rule.isComment(ruleObj)) {
        return;
    }

    const isMedia = Rule.isMediaRule(ruleObj);
    const ruleKey = isMedia ? Ast.MEDIA_PREFIX + (ruleObj as CssMediaRule).media : Rule.generateRuleKey(ruleObj);
    if (ruleKey === false) {
        return;
    }

    const entries = map.get(ruleKey) ?? [];
    for (const rule of isMedia ? (ruleObj as CssMediaRule).rules : [ruleObj]) {
        const entry = toEntry(rule);
        const existing = entries.find(({ hash }) => hash === entry.hash);

        if (existing) {
            // Of two identical rules the last one decides the cascade
            existing.position = Math.max(existing.position, entry.position);
        } else {
            entries.push(entry);
        }
    }
    map.set(ruleKey, entries);
};

const hasNoDeclarations = (rule: AnyCssRule): boolean => {
    const { declarations } = rule as { declarations?: unknown[] };
    return declarations ? declarations.length === 0 : rule.type === 'rule';
};

/**
 * Ast class with static functions to handle AST management.
 *
 * All methods are static. The class is never instantiated.
 */
class Ast {
    static TYPES_TO_REMOVE: ReadonlyArray<string> = ['comment'];
    static MEDIA_PREFIX = '@media ';

    static generateRuleMap(ast: CssStylesheet, ruleMap: RuleMap = new Map()): RuleMap {
        if (ast.type === 'stylesheet' && ast.stylesheet && Array.isArray(ast.stylesheet.rules)) {
            const restRules = ast.stylesheet.rules;
            for (const ruleObj of restRules) {
                handleRule(ruleObj, ruleMap);
            }
        }

        return ruleMap;
    }

    /**
     * Rebuilds the stylesheet in source order. The map groups rules by key, so
     * following the map instead would move rules and change the cascade.
     */
    static getAstOfRuleMap(ruleMap: RuleMap): CssStylesheet {
        const astRules: AnyCssRule[] = [];
        const entries = [...ruleMap]
            .flatMap(([ruleKey, ruleEntries]) => ruleEntries.map(entry => ({ ...entry, ruleKey })))
            .sort((entry1, entry2) => entry1.position - entry2.position);
        let currentMediaKey: string | null = null;

        for (const { rule, ruleKey } of entries) {
            if (hasNoDeclarations(rule)) {
                continue;
            }

            if (!Ast.isMediaObj(ruleKey)) {
                currentMediaKey = null;
                astRules.push(rule);
            } else if (ruleKey === currentMediaKey) {
                (astRules.at(-1) as CssMediaRule).rules.push(rule);
            } else {
                currentMediaKey = ruleKey;
                astRules.push({ type: 'media', media: ruleKey.replace(Ast.MEDIA_PREFIX, ''), rules: [rule] });
            }
        }

        return { type: 'stylesheet', stylesheet: { rules: astRules } };
    }

    static isMediaObj(ruleKey: string): boolean {
        return ruleKey.includes(Ast.MEDIA_PREFIX);
    }
}

export default Ast;
