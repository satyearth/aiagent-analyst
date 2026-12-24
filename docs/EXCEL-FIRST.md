# Working with Excel files

Choose a local `.xlsx` workbook. Use Attach in chat for CSV, TSV, delimited text, JSON, JSON Lines and Parquet.

**Upload → Preview → Clean → Dashboard → Report**

1. Choose Excel and select a local file. Size depends on available browser storage and memory. Review uncertain table selections, then use Preview to inspect the original sheets and search cells.
2. **Clean workbook** checks the workbook together. **Review recommended changes** shows a combined plan with examples, row counts, edits, financial impact when available and proposed sheet connections. **Approve & Clean** saves new working versions. Missing descriptions and unusual values remain intact by default. Optional inspection lets you check examples, change the selection or skip changes. If no changes are proposed, continue unchanged.
3. **Generate Dashboard** opens the workbook analysis regardless of the worksheet last viewed. Use **Analysis** to focus on a table and **More metrics** to inspect secondary figures. Changing worksheets in the grid does not choose a different analytical scope. The report follows the saved analytical filters.
4. Select **Prepare PDF Report**. The readable view groups the content by section. Use **Preview PDF pages** to check actual page breaks in a browser with a built-in PDF viewer. **Download PDF Report** saves the same PDF while that preview is open. Use the original download for workbook formatting and formulas. Regenerated Excel contains values and headers. Large regenerated exports can be limited to the active table.
5. Optional intelligence uses SmolLM2-360M-Instruct ([Apache-2.0 model card](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct)). WebLLM lists approximately 376 MB GPU memory for q4f16 or 580 MB for q4f32, plus browser overhead. Estimated downloads are 210–340 MB. No model is required.
