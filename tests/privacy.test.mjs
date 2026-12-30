// Test logic thuần của khóa Chỉ offline (chạy bằng node --test, không cần DOM).
import assert from "node:assert/strict";
import test from "node:test";

import { effectiveProvider, providerNotice } from "../src/privacy.ts";
import { compareVersions, hasPackUpdate } from "../src/version.ts";
import { isLanguageCode, matchesLanguage, sourceLocale } from "../src/languages.ts";

test("khóa Chỉ offline thắng mọi nhà cung cấp", () => {
  assert.equal(effectiveProvider("google", true), "offline");
  assert.equal(effectiveProvider("openai", true), "offline");
  assert.equal(effectiveProvider("auto", true), "offline");
  assert.equal(effectiveProvider("offline", true), "offline");
});

test("không bật khóa thì giữ nguyên nhà cung cấp", () => {
  assert.equal(effectiveProvider("google", false), "google");
  assert.equal(effectiveProvider("auto", false), "auto");
  assert.equal(effectiveProvider("offline", false), "offline");
});

test("thông báo trước khi dịch nêu rõ dữ liệu có rời máy hay không", () => {
  assert.match(providerNotice("google", true), /không rời khỏi máy/);
  assert.match(providerNotice("offline", false), /không rời khỏi máy/);
  assert.match(providerNotice("google", false), /Google Dịch/);
  assert.match(providerNotice("google", false), /MyMemory/);
  assert.match(providerNotice("auto", false), /Google Dịch/);
  assert.match(providerNotice("openai", false, "gpt-4o-mini"), /gpt-4o-mini/);
});

test("so sánh phiên bản theo đoạn số, không so chuỗi", () => {
  assert.ok(compareVersions("0.10.0", "0.9.0") > 0);
  assert.ok(compareVersions("0.9.0", "0.10.0") < 0);
  assert.equal(compareVersions("v1.2.3", "1.2.3"), 0);
  assert.equal(hasPackUpdate("0.9.0", "0.9.1"), true);
  assert.equal(hasPackUpdate("0.9.1", "0.9.1"), false);
});

test("mã ngôn ngữ và khớp cặp ngôn ngữ", () => {
  assert.equal(isLanguageCode("ja"), true);
  assert.equal(isLanguageCode("fr"), false);
  assert.equal(isLanguageCode(null), false);
  assert.equal(matchesLanguage("ja-vi", "ja"), true);
  assert.equal(matchesLanguage("vi-ja", "ja"), true);
  assert.equal(matchesLanguage("ja-vi", "ko"), false);
  assert.equal(matchesLanguage("ko-vi", "all"), true);
  assert.equal(sourceLocale("en-GB-vi"), "en-GB");
});
