import { startDemo } from "../dist/demo.js";

const shop = await startDemo(Number(process.env.PORT ?? 4174));
console.log(`Working shop     ${shop.before}\nChanged shop     ${shop.after}\nPress Ctrl+C to stop.`);
process.once("SIGINT", () => shop.close());
