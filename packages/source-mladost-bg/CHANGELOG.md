# Changelog

## 0.2.0

- Export `createSourceWithDependencies` so an instance can supply a Chromium launcher and request delay for listing and article requests.

## 0.1.1

- Adopt `source-web-utils` 0.3.1 so failed HTTP responses reject listing and detail requests before extraction.

## 0.1.0

- Extract Mladost's repair announcements into an independently versioned source package.
- Preserve literal article URLs, detail content and Bulgarian month dates.
- Reuse one browser and pace listing and detail attempts by two seconds.
