name: CI
"on": [push, pull_request]

permissions:
  contents: read

jobs:
  [=stageName]:
    runs-on: ubuntu-24.04
    steps:
<#list workflowSteps as step>
      - name: [=step.label]
<#if step.id == "checkout" || step.id == "setup">
<#list step.lines as line>
        [=line]
</#list>
<#else>
        run: |-
<#list step.lines as line>
          [=line]
</#list>
</#if>
</#list>