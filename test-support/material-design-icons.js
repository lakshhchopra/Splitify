// The real package ships only as an ES module, which Jest cannot load together with React Native.
// Icons are decoration, so tests only need something that renders.
const MaterialDesignIcons = () => null;

module.exports = { __esModule: true, default: MaterialDesignIcons, MaterialDesignIcons };
