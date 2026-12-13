import test from "node:test";
import assert from "node:assert/strict";
import {beginnerDomains,understandDataset,salesMeasures} from "../../src/lib/analytics/semantic-analysis.ts";

test("sales formulas ignore codes and ambiguous rates regardless of column order",()=>{
  const select = (...names) => salesMeasures(understandDataset({
    rowCount:20,columns:["Order ID","Quantity",...names].map(name=>({name,type:"DOUBLE"}))
  }).fields);
  assert.equal(select("Price Code","Rate","Price per Unit %"),undefined);
  assert.equal(select("Price Code","Unit Price (INR)")?.price.name,"Unit Price (INR)");
  assert.equal(select("Price USD","Price EUR"),undefined);
  assert.equal(select("Price per Unit","Sales Amount")?.recorded?.name,"Sales Amount");
});

const example = {rowCount:20,columns:["Customer ID","Stock Quantity","Price per Unit","Margin %","Postal Code","Units Sold"].map(name=>({name,type:"DOUBLE"}))};
test("non-additive values stay out of totals across every domain",()=>{
  assert.equal(beginnerDomains.length,30);
  for(const domain of beginnerDomains){
    const result=understandDataset(example,{domain});
    assert.deepEqual(result.additiveFields.map(f=>f.name),["Units Sold"],domain);
  }
});
test("unknown workbooks remain general and named business fields influence detection",()=>{
  for(const [expected,names] of [["General / Custom",["X","Y"]],["Marketing",["Clicks","Impressions","Campaign"]],["Education",["Student","Exam","Subject"]],["HR",["Employee ID","Department","Salary"]]]){
    assert.equal(understandDataset({columns:names.map(name=>({name,type:"VARCHAR"})),rowCount:5}).domain,expected);
  }
});
