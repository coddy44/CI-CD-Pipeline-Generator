pipeline {
    agent {
        docker { image 'node:[=languageVersion]' }
    }

    options {
        skipDefaultCheckout()
    }

    stages {
        stage('Checkout') {
            steps {
                [=steps.checkout[0]]
            }
        }

                stage('Build') {
                    steps {
                        sh '''
        <#list steps.install as line>
                            [=line]
        </#list>
                        '''
                        sh '[=steps.build[0]]'
                    }
                }
<#if steps.test??>

        stage('Test') {
            steps {
                sh '[=steps.test[0]]'
            }
        }
</#if>
    }

}