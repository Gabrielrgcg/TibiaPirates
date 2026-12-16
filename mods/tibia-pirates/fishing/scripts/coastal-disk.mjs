/** Private tooling keeps the repository default unless the operator explicitly overrides it. */
export function coastalDiskFloor(value=process.env.FISHING_COAST_MIN_FREE_MIB??'3072'){
 const mib=Number(value);if(!Number.isInteger(mib)||mib<64||mib>3072)throw Error('FISHING_COAST_MIN_FREE_MIB must be an integer from 64 through 3072.');return mib*1048576;
}
