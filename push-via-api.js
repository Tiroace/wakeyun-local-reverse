#!/usr/bin/env node
/**
 * push-via-api.js —— 当 github.com:443 直连不通、但 api.github.com 可达时，
 * 用 GitHub Git Data API（blobs → tree → commit → ref）把本地目录推成一次提交。
 *
 * 用法：node push-via-api.js <owner> <repo> <branch>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OWNER = process.argv[2] || 'Tiroace';
const REPO = process.argv[3] || 'wakeyun-local-reverse';
const BRANCH = process.argv[4] || 'main';
const ROOT = process.cwd();

const TOKEN = execSync('"C:\\Users\\Administrator\\.local\\gh\\gh.exe" auth token', { encoding: 'utf8' }).trim();
if (!TOKEN) { console.error('no gh token'); process.exit(2); }

const API = 'https://api.github.com';

async function gh(url, method, body) {
    const res = await fetch(API + url, {
        method: method || 'GET',
        headers: {
            'Authorization': 'Bearer ' + TOKEN,
            'Accept': 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'wakeyun-push',
            'Content-Type': 'application/json'
        },
        body: body ? JSON.stringify(body) : undefined
    });
    const txt = await res.text();
    if (!res.ok) throw new Error(method + ' ' + url + ' -> ' + res.status + ' ' + txt.slice(0, 300));
    try { return JSON.parse(txt); } catch (e) { return txt; }
}

function walk(dir, base, out) {
    for (const name of fs.readdirSync(dir)) {
        if (name === '.git' || name === 'node_modules') continue;
        const p = path.join(dir, name);
        const st = fs.statSync(p);
        if (st.isDirectory()) walk(p, base, out);
        else {
            const rel = path.relative(base, p).replace(/\\/g, '/');
            out.push({ abs: p, rel: rel, size: st.size });
        }
    }
    return out;
}

(async function () {
    const files = walk(ROOT, ROOT, []).sort((a, b) => a.rel.localeCompare(b.rel));
    console.log('files =', files.length, '| total =', (files.reduce((s, f) => s + f.size, 0) / 1048576).toFixed(1), 'MB');

    // 0) 空仓库需要先有一个 commit，Git Data API 才能用
    let parentSha = null;
    try {
        const r = await gh(`/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
        parentSha = r.object.sha;
        console.log('existing branch:', BRANCH, parentSha.slice(0, 8));
    } catch (e) {
        console.log('empty repo → creating bootstrap commit…');
        const bt = await gh(`/repos/${OWNER}/${REPO}/contents/.bootstrap`, 'PUT', {
            message: 'bootstrap',
            content: Buffer.from('bootstrap\n').toString('base64')
        });
        parentSha = bt.commit.sha;
        console.log('  bootstrap', parentSha.slice(0, 8));
    }

    const tree = [];
    let i = 0;
    for (const f of files) {
        i++;
        const buf = fs.readFileSync(f.abs);
        const blob = await gh(`/repos/${OWNER}/${REPO}/git/blobs`, 'POST', {
            content: buf.toString('base64'),
            encoding: 'base64'
        });
        tree.push({ path: f.rel, mode: '100644', type: 'blob', sha: blob.sha });
        if (i % 20 === 0 || i === files.length) console.log('  blob', i + '/' + files.length, f.rel);
    }

    console.log('create tree…');
    const t = await gh(`/repos/${OWNER}/${REPO}/git/trees`, 'POST', { tree: tree });
    console.log('  tree', t.sha);

    console.log('create commit…');
    const c = await gh(`/repos/${OWNER}/${REPO}/git/commits`, 'POST', {
        message: 'wakeyun local reverse: source bundle (vendor + deobfuscated + local implementations + tools + pipeline)',
        tree: t.sha,
        parents: [parentSha]
    });
    console.log('  commit', c.sha);

    await gh(`/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, 'PATCH', { sha: c.sha, force: true });
    console.log('  branch updated:', BRANCH);

    console.log('DONE https://github.com/' + OWNER + '/' + REPO);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
