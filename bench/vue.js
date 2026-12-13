import { createApp, h, ref } from "vue";
const variation = location.pathname.split("/")[2];
const edited = variation === "edited";
createApp({
  setup() {
    const active = ref(false);
    const filters = ref(false);
    const note = ref("");
    return () =>
      h("main", [
        h("h1", "Trips"),
        h(
          "button",
          {
            id: "trip-filter",
            onClick: () => {
              filters.value = !filters.value;
            },
            "aria-expanded": String(filters.value),
          },
          "Filters"
        ),
        ...(filters.value
          ? [
              h("button", { disabled: edited, onClick: () => (note.value = "2 results") }, "Direct flights"),
              h("label", [h("input", { type: "checkbox" }), "Morning only"]),
            ]
          : []),
        h(
          "button",
          {
            role: "switch",
            "aria-checked": String(active.value),
            onClick: () => (active.value = !active.value),
          },
          "Map view"
        ),
        ...(variation === "original" ? ["North", "South"] : ["South", "North"]).map((destination) =>
          h("article", { key: destination }, [
            h("h2", destination),
            h(
              "button",
              {
                onClick: () =>
                  (note.value = edited && destination === "North" ? "Closed" : destination + " gallery"),
              },
              "View gallery"
            ),
          ])
        ),
        h("p", note.value),
      ]);
  },
}).mount("#app");
