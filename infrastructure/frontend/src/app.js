import { Amplify } from "aws-amplify";
import { generateClient } from "aws-amplify/api";
import { PubSub } from "@aws-amplify/pubsub";

import { createLineChart } from "./line-chart.js";
import { createStateChart } from "./state-chart.js";

const config = window.APP_CONFIG;

Amplify.configure({
  Auth: {
    Cognito: {
      identityPoolId: config.identityPoolId,
      allowGuestAccess: true,
    },
  },
  API: {
    GraphQL: {
      endpoint: config.appSyncUrl,
      region: config.region,
      defaultAuthMode: "iam",
    },
  },
});

const graphqlClient = generateClient({ authMode: "iam" });

// By default, Amplify PubSub's MQTT client ID is the Cognito identity ID,
// which does not match this account's IoT policy (scoped to iot:Connect on
// client/website-* so web clients are distinguishable from the device's own
// "esp32_demo_thing" client ID). Without an explicit clientId matching that
// prefix, the CONNECT itself is denied by IAM - silently breaking both the
// live telemetry subscription and LED publish.
const pubsub = new PubSub({
  region: config.region,
  endpoint: `wss://${config.iotEndpoint}/mqtt`,
  clientId: `website-${crypto.randomUUID()}`,
});

const TELEMETRY_TOPIC = `${config.thingName}/telemetry`;
const LED_TOPIC = `${config.thingName}/led/set`;

const RANGE_SECONDS = {
  "1m": 60,
  "5m": 5 * 60,
  "15m": 15 * 60,
  "1h": 60 * 60,
  "24h": 24 * 60 * 60,
};

const HISTORY_QUERY = /* GraphQL */ `
  query GetTelemetryHistory($range: String!) {
    getTelemetryHistory(range: $range) {
      device_id
      temp_c
      rssi
      free_heap
      ts
    }
  }
`;

const LED_HISTORY_QUERY = /* GraphQL */ `
  query GetLedHistory {
    getLedHistory(limit: 20) {
      command
      ts
    }
  }
`;

const LOG_LED_COMMAND_MUTATION = /* GraphQL */ `
  mutation LogLedCommand($command: String!) {
    logLedCommand(command: $command) {
      command
      ts
    }
  }
`;

document.getElementById("device-name").textContent = config.thingName;

const charts = {
  temp: createLineChart(document.getElementById("chart-temp"), {
    seriesVar: "--series-1",
    unit: "°C",
    valueFormatter: (v) => v.toFixed(1),
  }),
  rssi: createLineChart(document.getElementById("chart-rssi"), {
    seriesVar: "--series-2",
    unit: "dBm",
    valueFormatter: (v) => Math.round(v).toString(),
  }),
  heap: createLineChart(document.getElementById("chart-heap"), {
    seriesVar: "--series-3",
    unit: "KB",
    valueFormatter: (v) => Math.round(v / 1024).toString(),
  }),
};

let currentRange = "1m";
let points = []; // raw telemetry rows: { temp_c, rssi, free_heap, ts }

function renderAll() {
  charts.temp.update(points.map((p) => ({ ts: p.ts, value: p.temp_c })));
  charts.rssi.update(points.map((p) => ({ ts: p.ts, value: p.rssi })));
  charts.heap.update(points.map((p) => ({ ts: p.ts, value: p.free_heap })));
}

function setLoading(isLoading) {
  for (const chart of Object.values(charts)) {
    chart.setLoading(isLoading);
  }
}

function trimToRange() {
  const cutoff = Math.floor(Date.now() / 1000) - RANGE_SECONDS[currentRange];
  points = points.filter((p) => p.ts >= cutoff);
}

async function loadHistory(range) {
  setLoading(true);
  try {
    const result = await graphqlClient.graphql({
      query: HISTORY_QUERY,
      variables: { range },
    });
    points = result.data.getTelemetryHistory.slice().sort((a, b) => a.ts - b.ts);
    renderAll();
  } catch (err) {
    console.error("Failed to load telemetry history", err);
  } finally {
    setLoading(false);
  }
}

document.getElementById("range-select").addEventListener("change", (evt) => {
  currentRange = evt.target.value;
  loadHistory(currentRange);
});

loadHistory(currentRange);

// Live updates: append each new telemetry publish, keep only points within
// the currently selected range, and re-render without waiting on a refetch.
pubsub.subscribe({ topics: [TELEMETRY_TOPIC] }).subscribe({
  next: (data) => {
    if (typeof data.temp_c !== "number" || typeof data.ts !== "number") {
      return;
    }
    points.push({
      temp_c: data.temp_c,
      rssi: data.rssi,
      free_heap: data.free_heap,
      ts: data.ts,
    });
    trimToRange();
    renderAll();
  },
  error: (err) => console.error("Telemetry subscription error", err),
});

// LED toggle: optimistic UI, fire-and-forget - the firmware does not publish
// its actual state anywhere, so this reflects only the last command sent.
const ledToggle = document.getElementById("led-toggle");
const ledHistoryList = document.getElementById("led-history-list");
const ledStateChart = createStateChart(document.getElementById("led-state-chart"), {
  seriesVar: "--good",
});
const LED_HISTORY_LIMIT = 20;
let ledHistory = [];

function renderLedHistory() {
  ledStateChart.update(ledHistory.map((e) => ({ ts: e.ts, command: e.command })));
  ledHistoryList.replaceChildren();
  for (const entry of ledHistory) {
    const item = document.createElement("li");
    item.className = "led-history-item";

    const dot = document.createElement("span");
    dot.className = `led-history-dot led-history-dot--${entry.command === "ON" ? "on" : "off"}`;

    const label = document.createElement("span");
    label.className = "led-history-command";
    label.textContent = entry.command;

    const time = document.createElement("span");
    time.className = "led-history-time";
    time.textContent = new Date(entry.ts * 1000).toLocaleTimeString();

    item.append(dot, label, time);
    ledHistoryList.appendChild(item);
  }
}

async function loadLedHistory() {
  try {
    const result = await graphqlClient.graphql({ query: LED_HISTORY_QUERY });
    ledHistory = result.data.getLedHistory;
    renderLedHistory();
  } catch (err) {
    console.error("Failed to load LED command history", err);
  }
}

loadLedHistory();

ledToggle.addEventListener("change", () => {
  const command = ledToggle.checked ? "ON" : "OFF";
  pubsub.publish({ topics: [LED_TOPIC], message: command }).catch((err) => {
    console.error("Failed to publish LED command", err);
  });

  graphqlClient
    .graphql({ query: LOG_LED_COMMAND_MUTATION, variables: { command } })
    .then((result) => {
      ledHistory = [result.data.logLedCommand, ...ledHistory].slice(0, LED_HISTORY_LIMIT);
      renderLedHistory();
    })
    .catch((err) => console.error("Failed to log LED command", err));
});
