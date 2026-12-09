test_that("the file list covers the runtime and the model", {
  f <- meaning_files()
  expect_true(all(c("lib/transformers.min.js", "lib/ort-wasm-simd-threaded.asyncify.wasm",
                    "models/nli-deberta-v3-xsmall/onnx/model_quantized.onnx") %in% f$path))
  expect_true("lib/ort-wasm-simd-threaded.asyncify.js" %in% f$path)   # saved as .js on purpose
  expect_true(all(grepl("^https://", f$url)))
  expect_true(all(f$required[f$path %in% c("lib/transformers.min.js", "lib/ort-wasm-simd-threaded.asyncify.js",
                                           "models/nli-deberta-v3-xsmall/config.json")]))
  fw <- meaning_files(webgpu = TRUE)
  expect_true("models/nli-deberta-v3-xsmall/onnx/model_fp16.onnx" %in% fw$path)
})

test_that("mirrors can stand in for jsDelivr and Hugging Face", {
  withr::local_options(worddiff.meaning_cdn = "https://mirror.example/tf",
                       worddiff.meaning_hub = "https://mirror.example/hub/")
  f <- meaning_files()
  expect_true(all(startsWith(f$url, "https://mirror.example/")))
  expect_true("https://mirror.example/tf/transformers.min.js" %in% f$url)
  expect_true("https://mirror.example/hub/onnx/model_quantized.onnx" %in% f$url)
})

test_that("status reads the cache folder, and remove empties it", {
  withr::local_envvar(R_USER_CACHE_DIR = withr::local_tempdir())
  st <- meaning_model_status()
  expect_false(st$ready)
  expect_identical(meaning_payload()$status, "absent")
  f <- meaning_files()
  for (p in f$path[f$required]) {
    dir.create(dirname(file.path(st$dir, p)), recursive = TRUE, showWarnings = FALSE)
    writeLines("x", file.path(st$dir, p))
  }
  expect_true(meaning_model_status()$ready)
  expect_false(meaning_model_status()$webgpu)
  expect_identical(meaning_payload()$status, "ready")
  expect_identical(as.character(meaning_payload()$dtypes), "q8")
  fp16 <- file.path(st$dir, "models/nli-deberta-v3-xsmall/onnx/model_fp16.onnx")
  writeLines("x", fp16)
  expect_true(meaning_model_status()$webgpu)
  expect_identical(as.character(meaning_payload()$dtypes), c("fp16", "q8"))
  expect_true(meaning_model_remove())
  expect_false(meaning_model_status()$ready)
})

test_that("payloads carry the meaning switch, and saved pages drop the model", {
  x <- diff_texts("It rose.", "It fell.", filename = "a.md", meaning = FALSE)
  expect_false(x$x$options$meaning)
  expect_null(x$x$meaning)
  p <- make_payload("two", x$x$panes, "a.md", model = list(status = "ready", base = "worddiff-meaning/"))
  expect_identical(p$meaning$status, "ready")
  out <- withr::local_tempfile(fileext = ".html")
  diff_save(worddiff_widget(p), out)
  html <- paste(readLines(out, warn = FALSE, encoding = "UTF-8"), collapse = "\n")
  expect_false(grepl("worddiff-meaning/", html, fixed = TRUE))
  expect_true(grepl("WorddiffMeaning", html, fixed = TRUE))
})
