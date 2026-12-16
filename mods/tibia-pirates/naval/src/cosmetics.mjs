/** Only appearance metadata crosses into the TFS entitlement catalog. */
export function cosmeticCatalog(catalog){
  return {items:catalog.items.map(({id,name,kind,included})=>Object.fromEntries(
    Object.entries({id,name,kind,included}).filter(([,value])=>value!==undefined)
  ))};
}
