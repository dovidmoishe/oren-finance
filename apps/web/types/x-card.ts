/** X card wire types. Defined in packages/contracts. */
import type { CreateXCardBasketResponse as ContractBasketResponse } from "@oren/contracts/x-card";
import type { BasketResponse } from "./execution";

export * from "@oren/contracts/x-card";

/**
 * The contract types the basket with the API's `Date` fields; JSON carries
 * them as strings, as the app's own `BasketResponse` says.
 */
export interface CreateXCardBasketResponse extends Omit<ContractBasketResponse, "basket"> {
  basket: BasketResponse;
}
