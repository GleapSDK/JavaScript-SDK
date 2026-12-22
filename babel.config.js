module.exports = {
  presets: [
    [
      "@babel/env",
      {
        // Runtime dependencies (modern-screenshot, rrweb) already require ES2020 (?. and ??),
        // so compiling all SDK modules for the same browser floor drops ES5 helper bloat.
        targets: { chrome: "80", edge: "80", firefox: "74", safari: "13.1", ios: "13.4", samsung: "13" },
      },
    ],
  ],
  plugins: [
    ["@babel/plugin-transform-class-properties"],
  ],
};
