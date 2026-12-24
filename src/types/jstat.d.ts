declare module "jstat" {
  interface Distribution {
    cdf(x:number,df:number,second?:number):number;
    inv(p:number,df:number):number;
  }
  const jstat:{studentt:Distribution;centralF:Distribution;chisquare:Distribution;normal:Distribution};
  export default jstat;
}
