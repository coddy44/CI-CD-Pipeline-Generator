stages:
    - [=stageName]

default:
    image: python:[=languageVersion]

verify:
    stage: [=stageName]
    script:
<#list scriptCommands as command>
        - |-
<#list command as line>
            [=line]
</#list>
</#list>