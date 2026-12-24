export const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const validNode=item=>uuid.test(item?.id)&&typeof item.name==="string"&&item.name.trim()!=="";
export function encodeMaterialQR(item,settings) {
  if(!validNode(item))throw Error("Invalid material");
  const {layout,paper,up,sides}=settings;
  const valid=layout==="B"
    ? ["B4","A3"].includes(paper)&&up===2&&sides==="D"
    : layout==="N"&&["A4","B5","A3","B4"].includes(paper)&&[1,2].includes(up)&&["S","D"].includes(sides);
  if(!valid)throw Error("Invalid print settings");
  return ["WORKSM1",item.id,layout,paper,up,sides].join("|");
}
