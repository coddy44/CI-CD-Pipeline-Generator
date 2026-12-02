pipeline {
    agent {
        docker { image 'maven:3.9-eclipse-temurin-[=languageVersion]' }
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
                sh '[=steps.build[0]]'
            }
        }
<#if steps.test??>

        stage('Test') {
            steps {
                sh '[=steps.test[0]]'
            }
            post {
                always {
                    junit allowEmptyResults: true, testResults: 'target/surefire-reports/*.xml'
                }
            }
        }
</#if>
<#if steps.docker??>

        stage('Docker') {
            when { branch '[=branch]' }
            steps {
                sh "[=steps.docker[0]]"
            }
        }
</#if>
    }
}
