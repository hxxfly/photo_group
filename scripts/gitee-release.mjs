// 把 GitHub Release 的安装包同步到 Gitee 同名发行版。
// 环境变量：
//   GITEE_TOKEN       必填，Gitee 私人令牌（projects 权限）
//   TAG               必填，发布 tag，例如 v0.1.0
//   GITEE_OWNER       可选，默认 hxxfly
//   GITEE_REPO        可选，默认 photo_group
//   ASSET_DIR         可选，待上传文件目录，默认 gitee-assets
//   GITHUB_REPOSITORY 可选，owner/repo，用于读取 GitHub Release 说明
//   GITHUB_TOKEN      可选，读取 GitHub Release 用的 token
//   RELEASE_BODY      可选，直接指定发行版说明

import { randomBytes } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import https from "node:https";
import path from "node:path";

const OWNER = process.env.GITEE_OWNER || "hxxfly";
const REPO = process.env.GITEE_REPO || "photo_group";
const TOKEN = process.env.GITEE_TOKEN;
const TAG = process.env.TAG;
const ASSET_DIR = process.env.ASSET_DIR || "gitee-assets";
const API = "https://gitee.com/api/v5";

if (!TOKEN) throw new Error("GITEE_TOKEN is required");
if (!TAG) throw new Error("TAG is required");

async function giteeRequest(method, apiPath, { query = {}, form = null } = {}) {
  const url = new URL(`${API}${apiPath}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const options = { method };
  if (form) {
    options.body = form;
  } else {
    url.searchParams.set("access_token", TOKEN);
  }
  const res = await fetch(url, options);
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: res.ok, status: res.status, data };
}

async function getReleaseBody() {
  if (process.env.RELEASE_BODY) return process.env.RELEASE_BODY;
  if (!process.env.GITHUB_REPOSITORY) return "";
  const headers = { Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(
    `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/releases/tags/${TAG}`,
    { headers },
  );
  if (!res.ok) {
    console.warn(`读取 GitHub Release 说明失败（${res.status}），使用空说明`);
    return "";
  }
  return (await res.json()).body || "";
}

async function findRelease() {
  const found = await giteeRequest(
    "GET",
    `/repos/${OWNER}/${REPO}/releases/tags/${TAG}`,
  );
  if (found.ok) return found.data;
  if (found.status !== 404) {
    throw new Error(`查询 Gitee 发行版失败：${found.status} ${JSON.stringify(found.data)}`);
  }
  return null;
}

async function createRelease(body) {
  const form = new FormData();
  form.append("access_token", TOKEN);
  form.append("tag_name", TAG);
  form.append("target_commitish", "main");
  form.append("name", `光影归档 ${TAG}`);
  form.append("body", body);
  form.append("prerelease", "false");
  const created = await giteeRequest(
    "POST",
    `/repos/${OWNER}/${REPO}/releases`,
    { form },
  );
  if (!created.ok) {
    throw new Error(`创建 Gitee 发行版失败：${created.status} ${JSON.stringify(created.data)}`);
  }
  return created.data;
}

async function deleteExistingAssets(release) {
  const listed = await giteeRequest(
    "GET",
    `/repos/${OWNER}/${REPO}/releases/${release.id}/attach_files`,
  );
  const assets = Array.isArray(listed.data) ? listed.data : [];
  for (const asset of assets) {
    const name = asset.name;
    const id = asset.id;
    if (!name || !id) continue;
    if (!/\.(dmg|exe)$/i.test(name)) continue;
    const del = await giteeRequest(
      "DELETE",
      `/repos/${OWNER}/${REPO}/releases/${release.id}/attach_files/${id}`,
    );
    if (del.ok) {
      console.log(`已删除旧附件 ${name}`);
    } else {
      console.warn(`删除旧附件失败 ${name}：${del.status}`);
    }
  }
}

function buildMultipartBody(fields, file) {
  const boundary = `----photoGroup${randomBytes(12).toString("hex")}`;
  const parts = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\n` +
          `Content-Disposition: form-data; name="${name}"\r\n\r\n` +
          `${value}\r\n`,
      ),
    );
  }
  parts.push(
    Buffer.from(
      `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="file"; filename="${file.name}"\r\n` +
        "Content-Type: application/octet-stream\r\n\r\n",
    ),
  );
  parts.push(file.buffer);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { boundary, body: Buffer.concat(parts) };
}

// 用 node:https 而不是 fetch 上传：内置 fetch（undici）默认 300 秒无响应头就中断，
// 境外 runner 上传大安装包到 Gitee 时容易超时。这里只在 15 分钟无任何响应时才放弃。
function postMultipart(urlString, fields, file) {
  return new Promise((resolve, reject) => {
    const { boundary, body } = buildMultipartBody(fields, file);
    const url = new URL(urlString);
    const req = https.request(
      {
        method: "POST",
        hostname: url.hostname,
        path: `${url.pathname}${url.search}`,
        headers: {
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Content-Length": body.length,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data = text;
          try {
            data = text ? JSON.parse(text) : null;
          } catch {
            data = text;
          }
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode,
            data,
          });
        });
      },
    );
    req.setTimeout(15 * 60 * 1000, () => {
      req.destroy(new Error("上传超时：15 分钟内服务器没有响应"));
    });
    req.on("error", reject);
    req.end(body);
  });
}

async function hasUploadedAsset(release, name) {
  const listed = await giteeRequest(
    "GET",
    `/repos/${OWNER}/${REPO}/releases/${release.id}/attach_files`,
  );
  const assets = Array.isArray(listed.data) ? listed.data : [];
  return assets.some((asset) => asset.name === name);
}

async function uploadAsset(release, name) {
  const buffer = await readFile(path.join(ASSET_DIR, name));
  const url = `${API}/repos/${OWNER}/${REPO}/releases/${release.id}/attach_files`;
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const uploaded = await postMultipart(url, { access_token: TOKEN }, { name, buffer });
      if (uploaded.ok) return uploaded;
      const error = new Error(
        `上传附件失败 ${name}：${uploaded.status} ${JSON.stringify(uploaded.data)}`,
      );
      // 4xx 一般是令牌或参数问题，重试没有意义
      error.noRetry = uploaded.status >= 400 && uploaded.status < 500;
      throw error;
    } catch (error) {
      // 超时可能发生在服务器已经收下文件之后，先确认附件是否已存在再决定是否重试
      const uploadedDespiteError = await hasUploadedAsset(release, name).catch(() => false);
      if (uploadedDespiteError) {
        console.log(`已上传 ${name}（上一次请求实际已成功）`);
        return { ok: true, status: 200, data: null };
      }
      if (error.noRetry || attempt === maxAttempts) throw error;
      console.warn(
        `上传 ${name} 第 ${attempt} 次失败：${error.message}，${attempt * 5} 秒后重试...`,
      );
      await new Promise((resolve) => setTimeout(resolve, attempt * 5000));
    }
  }
  throw new Error(`上传附件失败 ${name}：多次重试仍未成功`);
}

async function uploadAssets(release) {
  const entries = await readdir(ASSET_DIR, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && /\.(dmg|exe)$/i.test(e.name))
    .map((e) => e.name)
    .sort();
  if (files.length === 0) {
    throw new Error(`在 ${ASSET_DIR} 下没有找到 .dmg / .exe 安装包`);
  }
  for (const name of files) {
    const uploaded = await uploadAsset(release, name);
    const url =
      uploaded.data?.browser_download_url ||
      uploaded.data?.download_url ||
      uploaded.data?.url ||
      `https://gitee.com/${OWNER}/${REPO}/releases/download/${TAG}/${name}`;
    console.log(`已上传 ${name} -> ${url}`);
  }
  console.log(`完成：Gitee 发行版 ${TAG} 共 ${files.length} 个附件`);
}

const body = await getReleaseBody();
let release = await findRelease();
if (!release) {
  console.log(`Gitee 上不存在 ${TAG} 的发行版，正在创建...`);
  release = await createRelease(body);
  console.log(`已创建发行版：${release.id || release.tag_name}`);
} else {
  console.log(`Gitee 上已存在 ${TAG} 的发行版，更新附件`);
}
await deleteExistingAssets(release);
await uploadAssets(release);
