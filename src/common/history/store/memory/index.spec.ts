import { createInMemoryHistoryStore } from "./index";
import { describeHistoryStoreContract } from "../contract";

describeHistoryStoreContract("in-memory", {
  createStore: () => createInMemoryHistoryStore(),
});
